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
  transaction = (fn, readonly = false) =>
    client.$transaction(async (tx) => {
      if (!readonly) await tx.$queryRawUnsafe('SELECT 1 AS locked FROM pg_advisory_xact_lock(4314141)')
      return fn({
        all: (sql, ...args) => tx.$queryRawUnsafe(bind(sql), ...args),
        run: (sql, ...args) => tx.$executeRawUnsafe(bind(sql), ...args),
      })
    }, readonly ? { isolationLevel: 'RepeatableRead' } : {})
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

const active = "status NOT IN ('Completed','Cancelled')"
async function load(db, scope = {}) {
  let where = '', args = [], usersWhere = '', userArgs = []
  if (scope.create) {
    usersWhere = 'WHERE locations.online=1 OR users.id=(SELECT MAX(id) FROM users) OR LOWER(users.name)=LOWER(?)'
    userArgs = [scope.name || '']
  } else if (scope.uid != null) {
    where = 'WHERE rider=? OR driver=?'
    args = [scope.uid, scope.uid]
    usersWhere = `WHERE users.id=? OR locations.online=1
      OR users.id IN (SELECT driver FROM rides WHERE rider=?)
      OR users.id IN (SELECT rider FROM rides WHERE driver=?)`
    userArgs = [scope.uid, scope.uid, scope.uid]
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
  const history = !scope.create && !scope.active
  const [snapshot] = await db.all(`SELECT
    ${collection('users', !scope.payment && `SELECT users.id,users.name,users.role,users.bot,users.rating,
      locations.stop,locations.online FROM users LEFT JOIN locations ON users.id=locations.uid
      ${usersWhere} ORDER BY users.id`)},
    ${collection('attempts', history && `SELECT * FROM payment_attempts
      WHERE ride_id IN (SELECT id FROM rides ${where}) ORDER BY created_ms`)},
    ${collection('rides', !scope.create && `SELECT rides.*,trip_prices.details FROM rides
      LEFT JOIN trip_prices ON rides.id=trip_prices.ride_id ${where} ORDER BY rides.id DESC`)},
    ${scope.booking ? '(SELECT MAX(id) FROM rides)' : 'NULL'} AS last_id`,
    ...userArgs, ...(history ? args : []), ...args)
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
    ...(scope.booking ? { nextId: (snapshot.last_id || 0) + 1 } : {}),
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
  const changed = (row) => previous[row.id] !== JSON.stringify(row)
  for (const u of state.users.filter(changed)) {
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
    await db.run(
      `INSERT INTO rides VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET driver=excluded.driver,origin=excluded.origin,
      status=excluded.status,paid=excluded.paid,changed=excluded.changed,skipped=excluded.skipped`,
      r.id,
      r.rider,
      r.driver ?? null,
      r.from,
      r.to,
      r.origin ?? null,
      r.fare,
      r.status,
      Number(r.demo),
      Number(!!r.paid),
      r.created,
      r.time,
      JSON.stringify(r.skipped),
    )
    const prior = previous['r' + r.id]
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
    if (r.pricing && !previous['r' + r.id])
      await db.run('INSERT INTO trip_prices VALUES(?,?)', r.id, JSON.stringify(r.pricing))
  }
}

module.exports = (initial) => {
  const ready = transaction(async (db) => {
    for (const sql of schema
      .split(';')
      .map((x) => x.trim())
      .filter(Boolean))
      await db.run(sql)
    if ((await db.all('SELECT id FROM users LIMIT 1')).length) return
    const legacy = !pg && (await db.all("SELECT name FROM sqlite_master WHERE name='state'")).length
    await save(db, legacy ? JSON.parse((await db.all('SELECT data FROM state'))[0].data) : initial)
  })
  const store = {
    ready,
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
    pending: () => query(`SELECT id,status,demo,changed FROM rides WHERE ${active}`),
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
      return transaction(async (db) => {
        const state = await load(db, scope)
        const previous = {}
        for (const u of state.users) previous[u.id] = JSON.stringify(u)
        for (const r of state.rides) previous['r' + r.id] = JSON.stringify(r)
        if (scope?.quoteUid && scope?.quoteId) {
          const [row] = await db.all(
            'SELECT quote_id, details, expires FROM dispatch_quotes WHERE uid=?',
            scope.quoteUid,
          )
          if (row && row.quote_id === scope.quoteId && Number(row.expires) > Date.now()) {
            state.dbQuote = JSON.parse(row.details)
          }
        }
        const result = fn(state)
        await save(db, state, previous)
        if (state.redeemedQuote && scope?.quoteUid) {
          await db.run('DELETE FROM dispatch_quotes WHERE uid=?', scope.quoteUid)
        }
        return result
      })
    },
  }
  for (const name of ['read', 'update', 'demand', 'credentials', 'saveQuote']) {
    const run = store[name]
    store[name] = (...args) => require('./timing').measure('db', () => run(...args))
  }
  return store
}
