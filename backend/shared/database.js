const schema = require('fs').readFileSync(__dirname + '/../../schema.sql', 'utf8')
const pg = process.env.DISPATCH_ENGINE === 'postgres'
let transaction
if (pg) {
  const url = new URL(process.env.DISPATCH_DATABASE_URL)
  if (!url.searchParams.has('connect_timeout')) url.searchParams.set('connect_timeout', '30')
  if (url.hostname.includes('-pooler.')) url.searchParams.set('pgbouncer', 'true')
  const client = new (require('@prisma/client').PrismaClient)({
    datasourceUrl: url.href,
    transactionOptions: { maxWait: 30000, timeout: 60000 },
  })
  transaction = (fn) =>
    client.$transaction(async (tx) => {
      await tx.$queryRawUnsafe('SELECT 1 AS locked FROM pg_advisory_xact_lock(4314141)')
      return fn({
        all: (sql) => tx.$queryRawUnsafe(sql),
        run: (sql, ...values) => {
          let n = 0
          return tx.$executeRawUnsafe(
            sql.replace(/\?/g, () => '$' + ++n),
            ...values,
          )
        },
      })
    })
} else {
  const db = new (require('node:sqlite').DatabaseSync)(process.env.DISPATCH_DB || 'dispatch.db')
  db.exec('PRAGMA busy_timeout=10000')
  const adapter = {
    all: (sql) => db.prepare(sql).all(),
    run: (sql, ...values) => db.prepare(sql).run(...values),
  }
  let queue = Promise.resolve()
  transaction = (fn) => {
    const job = queue.then(async () => {
      db.exec('BEGIN IMMEDIATE')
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

async function load(db) {
  const users = await db.all(
    'SELECT users.*,locations.stop,locations.online FROM users LEFT JOIN locations ON users.id=locations.uid ORDER BY users.id',
  )
  const payments = new Map()
  for (const row of await db.all('SELECT * FROM payment_attempts ORDER BY created_ms')) {
    if (!payments.has(row.ride_id)) payments.set(row.ride_id, [])
    payments
      .get(row.ride_id)
      .push({ ref: row.ref, outcome: row.outcome, time: Number(row.created_ms) })
  }
  const rides = await db.all(
    'SELECT rides.*,trip_prices.details FROM rides LEFT JOIN trip_prices ON rides.id=trip_prices.ride_id ORDER BY rides.id DESC',
  )
  return {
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
    await db.run(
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
  return {
    ready,
    read: async () => {
      await ready
      return transaction(load)
    },
    update: async (fn) => {
      await ready
      return transaction(async (db) => {
        const state = await load(db)
        const previous = {}
        for (const u of state.users) previous[u.id] = JSON.stringify(u)
        for (const r of state.rides) previous['r' + r.id] = JSON.stringify(r)
        const result = fn(state)
        await save(db, state, previous)
        return result
      })
    },
  }
}
