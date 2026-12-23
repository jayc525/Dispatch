const schema = require('fs').readFileSync(__dirname + '/../../schema.sql', 'utf8')
const pg = process.env.DISPATCH_ENGINE === 'postgres'
let transaction, query
const bind = (sql) => {
  let n = 0
  return sql.replace(/\?/g, () => '$' + ++n)
}
if (pg) {
  const url = new URL(process.env.DISPATCH_DATABASE_URL)
  if (!url.searchParams.has('connect_timeout')) url.searchParams.set('connect_timeout', '30')
  if (url.hostname.includes('-pooler.')) url.searchParams.set('pgbouncer', 'true')
  const client = new (require('@prisma/client').PrismaClient)({
    datasourceUrl: url.href,
    transactionOptions: { maxWait: 30000, timeout: 60000 },
  })
  query = (sql, ...args) => client.$queryRawUnsafe(bind(sql), ...args)
  transaction = (fn, readonly = false, options = {}) =>
    client.$transaction(async (tx) => {
      return fn({
        all: (sql, ...args) => tx.$queryRawUnsafe(bind(sql), ...args),
        run: (sql, ...args) => tx.$executeRawUnsafe(bind(sql), ...args),
      })
    }, readonly ? { isolationLevel: 'RepeatableRead' } : options)
} else {
  const db = new (require('node:sqlite').DatabaseSync)(process.env.DISPATCH_DB || 'dispatch.db')
  db.exec('PRAGMA busy_timeout=10000')
  const adapter = {
    all: (sql, ...args) => db.prepare(sql).all(...args),
    run: (sql, ...values) => db.prepare(sql).run(...values),
  }
  let queue = Promise.resolve()
  query = (sql, ...args) => transaction(db => db.all(sql, ...args), true)
  transaction = (fn, readonly = false) => {
    const job = queue.then(async () => {
      db.exec(readonly ? 'BEGIN' : 'BEGIN IMMEDIATE')
      try {
        const result = await fn(adapter)
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    })
    queue = job.catch(() => {})
    return job
  }
}

const uniqueViolation = err => err.meta?.code === '23505' || /UNIQUE constraint failed/.test(err.message)
const conflict = () => Object.assign(Error('Ride changed. Refresh and try again.'), { status: 409 })
const active = "status NOT IN ('Completed','Cancelled')"
async function load(db, scope = {}) {
  let where = '', args = [], usersWhere = '', userArgs = []
  let prefix = '', params = [], details = 'trip_prices.details'
  const paged = scope.uid != null
  if (paged) {
    const uid = scope.uid
    const before = scope.before ?? 2147483648
    const method = pg ? "details::jsonb->>'method'" : "json_extract(details,'$.method')"
    prefix = `WITH history AS (
        SELECT id FROM rides WHERE (rider=? OR driver=?) AND id<? AND status IN ('Completed','Cancelled')
        ORDER BY id DESC LIMIT 11
      ), due AS (
        SELECT id FROM rides JOIN trip_prices ON ride_id=id WHERE rider=? AND status='Completed'
        AND paid=0 AND ${method}='online' ORDER BY id DESC LIMIT 1
      ), selected AS (
        SELECT id FROM history ORDER BY id DESC LIMIT 10
      ), visible AS (
        SELECT id FROM selected UNION SELECT id FROM due UNION
        SELECT id FROM rides WHERE (rider=? OR driver=?) AND ${active}
      )`
    params = [uid, uid, before, uid, uid, uid]
    where = 'WHERE rides.id IN (SELECT id FROM visible)'
    usersWhere = `WHERE users.id=? OR locations.online=1
      OR users.id IN (SELECT driver FROM rides ${where})
      OR users.id IN (SELECT rider FROM rides ${where})`
    userArgs = [uid]
    const compact = pg ? "CAST(details::jsonb #- '{road,points}' AS TEXT)" : "json_remove(details,'$.road.points')"
    details = `CASE WHEN ${active} THEN details ELSE ${compact} END`
  } else if (scope.active) {
    where = 'WHERE ' + active
    usersWhere = "WHERE users.role='driver' OR users.id=?"
    userArgs = [scope.actor || 0]
  } else if (scope.payment) {
    where = 'WHERE rides.id=?'
    args = [scope.payment]
  }
  // One statement gives every collection the same snapshot, even without an explicit read transaction.
  const columns = {
    users: 'id name role bot rating stop online',
    rides: 'id rider driver pickup destination origin fare status demo paid created changed skipped details',
    attempts: 'ref ride_id outcome created_ms',
  }
  function collection(name, sql) {
    if (!sql) return "'[]' AS " + name
    const fields = columns[name].split(' ').map(k => `'${k}',src.${k}`).join(',')
    const aggregate = pg ? 'CAST(json_agg(src) AS TEXT)' : `json_group_array(json_object(${fields}))`
    return `(SELECT ${aggregate} FROM (${sql}) AS src) AS ${name}`
  }
  const history = !scope.active
  const [snapshot] = await db.all(`${prefix} SELECT
    ${collection('users', !scope.payment && `SELECT users.id,users.name,users.role,users.bot,users.rating,
      locations.stop,locations.online FROM users LEFT JOIN locations ON users.id=locations.uid
      ${usersWhere} ORDER BY users.id`)},
    ${collection('attempts', history && `SELECT * FROM payment_attempts
      WHERE ride_id IN (SELECT id FROM rides ${where}) ORDER BY created_ms`)},
    ${collection('rides', `SELECT rides.*,${details} AS details FROM rides
      LEFT JOIN trip_prices ON rides.id=trip_prices.ride_id ${where} ORDER BY rides.id DESC`)},
    ${paged ? `(SELECT COUNT(*) FROM history) AS n,
      (SELECT MIN(id) FROM selected) AS cursor_id,
      (SELECT id FROM due) AS due_id,
      (SELECT COALESCE(SUM(fare),0) FROM rides WHERE driver=? AND paid=1 AND status='Completed') AS earnings` : 'NULL AS earnings'}`,
    ...params, ...userArgs, ...(history ? args : []), ...args, ...(paged ? [scope.uid] : []))
  const users = JSON.parse(snapshot.users || '[]')
  const attempts = JSON.parse(snapshot.attempts || '[]')
  const rides = JSON.parse(snapshot.rides || '[]')
  const payments = new Map()
  for (const row of attempts) {
    if (!payments.has(row.ride_id)) payments.set(row.ride_id, [])
    payments
      .get(row.ride_id)
      .push({ ref: row.ref, outcome: row.outcome, time: Number(row.created_ms) })
  }
  return {
    ...(paged ? {
      nextBefore: Number(snapshot.n) > 10 ? snapshot.cursor_id : null,
      oldest: snapshot.cursor_id,
      before: scope.before,
      dueId: snapshot.due_id,
      earnings: Number(snapshot.earnings),
    } : {}),
    users: users.map(({ stop, online, bot, ...u }) => ({
      ...u,
      at: stop,
      online: !!online,
      bot: !!bot,
    })),
    rides: rides.map(
      ({ pickup, destination, changed, created, paid, demo, skipped, details, ...r }) => ({
        ...r,
        payments: payments.get(r.id) || [],
        pricing: details ? JSON.parse(details) : null,
        from: pickup,
        to: destination,
        time: Number(changed),
        created: Number(created),
        paid: !!paid,
        demo: !!demo,
        skipped: JSON.parse(skipped),
      }),
    ),
  }
}

async function save(db, state, previous = {}) {
  const recipients = new Set()
  const changed = (row) => previous[row.id] !== JSON.stringify(row)
  for (const u of state.users.filter(changed)) {
    recipients.add(u.id)
    if (!previous[u.id]) await db.run(
      'INSERT INTO users VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',
      u.id,
      u.name,
      u.role,
      u.hash ?? null,
      Number(!!u.bot),
      u.rating ?? null,
    )
    if (u.role === 'driver')
      await db.run(
        'INSERT INTO locations VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET stop=excluded.stop, online=excluded.online',
        u.id,
        u.at,
        Number(u.online),
      )
  }
  for (const r of state.rides) {
    if (previous['r' + r.id] === JSON.stringify(r)) continue
    recipients.add(r.rider)
    if (r.driver) recipients.add(r.driver)
    const prior = previous['r' + r.id]
    if (prior) {
      const old = JSON.parse(prior)
      if (old.driver) recipients.add(old.driver)
      if (pg && r.driver && old.driver !== r.driver) {
        const [location] = await db.all('SELECT online,stop FROM locations WHERE uid=? FOR UPDATE', r.driver)
        if (!location?.online || location.stop !== r.origin) throw conflict()
      }
      const result = await db.run(
        `UPDATE rides SET driver=?,origin=?,status=?,paid=?,changed=?,skipped=?
         WHERE id=? AND status=? AND changed=? AND paid=? AND COALESCE(driver,0)=?`,
        r.driver ?? null, r.origin ?? null, r.status, Number(!!r.paid), r.time, JSON.stringify(r.skipped),
        r.id, old.status, old.time, Number(old.paid), old.driver ?? 0)
      if ((result.changes ?? result) !== 1) throw conflict()
    } else {
      if (pg && r.driver) {
        const [location] = await db.all('SELECT online,stop FROM locations WHERE uid=? FOR UPDATE', r.driver)
        if (!location?.online || location.stop !== r.origin) throw conflict()
      }
      const values = [r.rider, r.driver ?? null, r.from, r.to, r.origin ?? null, r.fare, r.status,
        Number(r.demo), Number(!!r.paid), r.created, r.time, JSON.stringify(r.skipped)]
      const explicit = r.id != null
      if (explicit) values.unshift(r.id)
      const [row] = await db.all(
        `INSERT INTO rides(${explicit ? 'id,' : ''}rider,driver,pickup,destination,origin,fare,status,demo,paid,created,changed,skipped)
         VALUES(${values.map(() => '?').join(',')}) RETURNING id`, ...values)
      r.id = row.id
    }
    const count = prior ? JSON.parse(prior).payments?.length || 0 : 0
    for (const payment of (r.payments || []).slice(count)) {
      await db.run(
        'INSERT INTO payment_attempts(ref,ride_id,outcome,created_ms) VALUES(?,?,?,?)',
        payment.ref,
        r.id,
        payment.outcome,
        payment.time,
      )
    }
    if (r.pricing && !prior)
      await db.run('INSERT INTO trip_prices VALUES(?,?)', r.id, JSON.stringify(r.pricing))
  }
  return [...recipients]
}

module.exports = (initial) => {
  const ready = process.send && process.env.DISPATCH_SCHEMA_READY === '1'
    ? query('SELECT 1 AS connected')
    : transaction(prepareSchema, false, { timeout: 120000 })
  async function prepareSchema(db) {
    // Only schema initialization and seeding need serialization across workers.
    if (pg) await db.all('SELECT 1 AS locked FROM pg_advisory_xact_lock(4314141)')
    for (const sql of schema
      .split(';')
      .map((x) => x.trim())
      .filter(Boolean))
      await db.run(sql)
    if (!(await db.all('SELECT id FROM users LIMIT 1')).length) {
      const legacy = !pg && (await db.all("SELECT name FROM sqlite_master WHERE name='state'")).length
      await save(db, legacy ? JSON.parse((await db.all('SELECT data FROM state'))[0].data) : initial)
    }
    if (pg) {
      for (const table of ['users', 'rides']) {
        const [column] = await db.all(
          "SELECT is_identity,column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=? AND column_name='id'", table)
        if (column.is_identity === 'NO' && column.column_default == null) {
          const [row] = await db.all(`SELECT COALESCE(MAX(id),0) AS last FROM ${table}`)
          await db.run(`ALTER TABLE ${table} ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (START WITH ${Number(row.last)+1})`)
        }
      }
    }
  }
  const store = {
    ready,
    async limit(bucket, maximum) {
      await ready
      const now = Date.now()
      const rows = await query(
        `INSERT INTO request_limits(bucket,expires,hits) VALUES(?,?,1)
         ON CONFLICT(bucket) DO UPDATE SET
           hits=CASE WHEN request_limits.expires<=? THEN 1 ELSE request_limits.hits+1 END,
           expires=CASE WHEN request_limits.expires<=? THEN excluded.expires ELSE request_limits.expires END
         WHERE request_limits.expires<=? OR request_limits.hits<?
         RETURNING hits`, bucket, now + 60000, now, now, now, maximum)
      if (!rows.length) throw Object.assign(Error('Too many attempts. Try again in a minute.'), { status: 429 })
      if (Math.random() < 0.01) await transaction(db => db.run('DELETE FROM request_limits WHERE expires<=?', now))
    },
    async createUser(user) {
      await ready
      try {
        return await transaction(async db => {
          const [row] = await db.all(
            'INSERT INTO users(name,role,hash,bot,rating) VALUES(?,?,?,0,?) RETURNING id',
            user.name || require('node:crypto').randomUUID(), user.role, user.hash ?? null, user.rating ?? null)
          if (!user.name) await db.run('UPDATE users SET name=? WHERE id=?', 'Guest ' + row.id, row.id)
          if (user.role === 'driver') await db.run('INSERT INTO locations VALUES(?,2,0)', row.id)
          return row.id
        })
      } catch (err) {
        if (uniqueViolation(err)) throw Object.assign(Error('Name already taken'), { status: 400 })
        throw err
      }
    },
    async summary(places) {
      await ready
      return require('../ride-service/analytics')(query, places)
    },
    async demand(demo) {
      const [row] = await query(`SELECT
        (SELECT COUNT(*) FROM rides WHERE ${active} AND demo=?) AS demand,
        (SELECT COUNT(*) FROM users u JOIN locations l ON l.uid=u.id
         WHERE u.role='driver' AND l.online=1 AND u.bot=?) AS supply`, Number(demo), Number(demo))
      return { demand: Number(row.demand), supply: Number(row.supply) }
    },
    async credentials(name) {
      const [user] = await query('SELECT id,hash FROM users WHERE LOWER(name)=LOWER(?)', name)
      return user
    },
    pending: () => query(`SELECT id,status,demo,changed,driver,created,origin,pickup,
      CASE WHEN status='Riding' THEN ${pg ? "details::jsonb #>> '{road,km}'" : "json_extract(details,'$.road.km')"} END AS km
      FROM rides LEFT JOIN trip_prices ON ride_id=id WHERE ${active}`),
    searching: () => query("SELECT id,status FROM rides WHERE status='Searching'"),
    saveQuote: async (uid, q) => {
      await ready
      return transaction((db) =>
        db.run(
          `INSERT INTO dispatch_quotes(uid, quote_id, details, expires) VALUES(?,?,?,?)
           ON CONFLICT(uid) DO UPDATE SET quote_id=excluded.quote_id, details=excluded.details, expires=excluded.expires`,
          uid,
          q.id,
          JSON.stringify(q),
          q.expires,
        ),
      )
    },
    read: async (scope) => {
      await ready
      return load({ all: query }, scope)
    },
    update: async (fn, scope) => {
      await ready
      let recipients
      const output = await transaction(async (db) => {
        if (pg && scope?.location) await db.all('SELECT uid FROM locations WHERE uid=? FOR UPDATE', scope.actor)
        if (pg && scope?.payment) await db.all('SELECT id FROM rides WHERE id=? FOR UPDATE', scope.payment)
        if (pg && scope?.actor) await db.all('SELECT id FROM users WHERE id=? FOR UPDATE', scope.actor)
        const state = await load(db, scope)
        const previous = {}
        for (const u of state.users) previous[u.id] = JSON.stringify(u)
        for (const r of state.rides) previous['r' + r.id] = JSON.stringify(r)
        if (scope?.quoteUid && scope?.quoteId) {
          const [row] = await db.all(
            'SELECT quote_id, details, expires FROM dispatch_quotes WHERE uid=?' + (pg ? ' FOR UPDATE' : ''),
            scope.quoteUid,
          )
          if (row && row.quote_id === scope.quoteId && Number(row.expires) > Date.now()) {
            state.dbQuote = JSON.parse(row.details)
          }
        }
        const result = fn(state)
        try {
          recipients = await save(db, state, previous)
        } catch (err) {
          if (pg && uniqueViolation(err)) throw conflict()
          throw err
        }
        if (state.redeemedQuote && scope?.quoteUid) {
          await db.run('DELETE FROM dispatch_quotes WHERE uid=?', scope.quoteUid)
        }
        return result
      })
      if (recipients.length) scope?.notify?.(recipients)
      return output
    },
  }
  for (const name of ['read', 'update', 'demand', 'credentials', 'saveQuote']) {
    const run = store[name]
    store[name] = (...args) => require('./timing').measure('db', () => run(...args))
  }
  return store
}
