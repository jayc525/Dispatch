process.env.GROQ_API_KEY = ''
process.env.DISPATCH_STACK = '0'
process.env.DISPATCH_SOCKET = '1'
process.env.DISPATCH_ENGINE = 'sqlite'
process.env.DISPATCH_DB = ':memory:'
const test = require('node:test')
const assert = require('node:assert/strict')
process.env.JWT_SECRET = require('node:crypto').randomUUID()
process.env.ADMIN_KEY = require('node:crypto').randomUUID()
const app = require('./server')
test('production credentials are mandatory and independent', () => {
  const { secrets } = require('./environment/config')
  const env = { VERCEL: '1', JWT_SECRET: 'a'.repeat(32) }
  assert.throws(() => secrets(env), /ADMIN_KEY/)
  assert.throws(() => secrets({ ...env, ADMIN_KEY: env.JWT_SECRET }), /ADMIN_KEY/)
  assert.doesNotThrow(() => secrets({ ...env, ADMIN_KEY: 'b'.repeat(32) }))
})
test('guest, matching, permissions, dispatch and completion', async (t) => {
  await app.ready
  t.after(() => app.shutdown())
  const server = app.listen(0, '127.0.0.1')
  await require('events').once(server, 'listening')
  app.attach(server)
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  const health = await (await fetch(base + '/health')).json()
  assert.deepEqual(Object.keys(health.services), [
    'auth',
    'ride',
    'location',
    'payment',
    'matching',
    'notification',
  ])
  assert.equal(new Set([health.gateway, ...Object.values(health.services)]).size, 7)
  assert.equal((await fetch(base + '/api/state')).status, 401)
  assert.match(await (await fetch(base)).text(), /socket.io.js/)
  async function call(path, token, data, status = 200) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + path, {
      method: data ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
    const body = await res.json()
    if (path === '/api/quote' && res.ok) {
      assert.match(res.headers.get('server-timing'), /route;dur=[0-9]+/)
      assert.match(res.headers.get('server-timing'), /db;dur=[0-9]+/)
    }
    assert.equal(res.status, status, JSON.stringify(body))
    return body
  }
  const missing = require('jsonwebtoken').sign({ id: 999999 }, process.env.JWT_SECRET)
  await call('/api/state', missing, undefined, 401)
  const full = { name: '  Test   Rider ', password: require('crypto').randomUUID(), role: 'rider' }
  const signup = await call('/auth', null, { ...full, signup: true })
  assert.equal(signup.state.user.name, 'Test Rider')
  assert.ok(!('hash' in signup.state.user))
  await call('/auth', null, { ...full, password: 'incorrect' }, 400)
  const login = await call('/auth', null, { ...full, name: 'test rider' })
  assert.equal(login.state.user.name, 'Test Rider')
  assert.deepEqual(login.state.user, (await call('/api/state', login.token)).user)
  await call('/auth', null, { ...full, name: 'Test Rider', signup: true }, 400)
  await call('/auth', null, { ...full, name: 'Guest 99', signup: true }, 400)
  const { token: guest, state: initial } = await call('/guest', null, {})
  assert.match(initial.user.name, /^Guest [0-9]+$/)
  assert.deepEqual(initial.rides, [])
  assert.equal(initial.user.id, (await call('/api/state', guest)).user.id)
  const act = (token, action, extra = {}, status) =>
    call('/api/action', token, { action, ...extra }, status)
  const state = (token) => call('/api/state', token)
  const socket = require('socket.io-client').io(base, {
    auth: { token: guest },
    reconnection: false,
  })
  t.after(() => socket.disconnect())
  await require('events').once(socket, 'connect', { signal: AbortSignal.timeout(5000) })
  const other = require('socket.io-client').io(base, { auth: { token: login.token }, reconnection: false })
  t.after(() => other.disconnect())
  await require('events').once(other, 'connect', { signal: AbortSignal.timeout(5000) })
  let unrelated = 0
  other.on('refresh', () => unrelated++)
  await call('/api/state?before=-2', guest, undefined, 400)
  const signal = require('events').once(socket, 'refresh', { signal: AbortSignal.timeout(5000) })
  const trip = { from: 2, to: 4, demo: true }
  const offer = await call('/api/quote', guest, trip)
  await act(guest, 'book', { ...trip, quote: 'invalid' }, 400)
  await act(guest, 'book', { ...trip, quote: offer.id, fare: 1 })
  await signal
  await call('/api/chat', login.token, { id: 1, message: 'Hello' }, 400)
  assert.equal((await state(guest)).rides[0].fare, offer.fare)
  assert.equal((await state(guest)).rides[0].pricing.id, offer.id)
  assert.equal((await state(guest)).rides[0].status, 'Offered')
  await act(guest, 'book', trip, 400)
  await act(guest, 'cancel', { id: 1 })
  const auth = { name: 'LocalDriver', password: require('crypto').randomUUID(), role: 'driver' }
  await call('/auth', null, { ...auth, signup: true })
  const driver = (await call('/auth', null, auth)).token
  await t.test('reject malformed flags and authentication headers', async () => {
    await act(driver, 'location', { from: 2, online: 'false' }, 400)
    assert.equal((await state(driver)).user.online, false)
    await call('/auth', null, { ...full, signup: 'false' }, 400)
    const invalid = await fetch(base + '/api/state', {
      headers: { Authorization: 'Invalid' + guest },
    })
    assert.equal(invalid.status, 401)
    const result = await fetch(base + '/api/state', {
      headers: { Authorization: 'Bearer ' + guest },
    })
    assert.equal(result.headers.get('cache-control'), 'no-store')
    assert.match(result.headers.get('server-timing'), /^dispatch;dur=[0-9.]+, db;dur=[0-9]+$/)
    assert.ok(!('hash' in (await result.json()).user))
  })
  await act(driver, 'location', { from: 2, online: true })
  const real = await call('/api/quote', guest, { ...trip, demo: false })
  await act(guest, 'book', { ...trip, demo: false, quote: real.id })
  await act(guest, 'Offered', { id: 2 }, 400)
  for (const action of ['Offered', 'Accepted', 'Arrived', 'Riding']) {
    assert.equal((await state(driver)).rides[0].status, action)
    await act(driver, action, { id: 2 })
  }
  assert.equal((await state(guest)).rides[0].status, 'Completed')
  assert.equal((await state(driver)).user.at, 4)
  assert.equal((await state(guest)).rides[0].payments[0].outcome, 'Paid')
  const online = { ...trip, demo: false, method: 'online' }
  const estimate = await call('/api/quote', guest, online)
  await act(guest, 'book', { ...online, quote: estimate.id })
  const pay = (who, outcome, status = 200) =>
    call('/api/payment', who, { id: 3, outcome, fare: 1 }, status)
  await pay(guest, 'Paid', 400)
  for (const action of ['Offered', 'Accepted', 'Arrived', 'Riding'])
    await act(driver, action, { id: 3 })
  await pay(driver, 'Paid', 400)
  await pay(guest, 'Failed')
  assert.equal((await state(guest)).rides[0].paid, false)
  const [first, second] = await Promise.all([pay(guest, 'Paid'), pay(guest, 'Paid')])
  assert.equal(first.ref, second.ref)
  const paid = (await state(guest)).rides[0]
  assert.equal(paid.fare, estimate.fare)
  assert.deepEqual((await state(login.token)).rides, [])
  const driverLogin = await call('/auth', null, auth)
  assert.equal(driverLogin.state.rides[0].riderName, initial.user.name)
  assert.equal(driverLogin.state.rides[0].payments.length, 2)
  assert.equal(paid.paid, true)
  await t.test('operator access and paid fare totals', async () => {
    await call('/admin/summary', guest, undefined, 403)
    const stats = await call('/admin/summary', app.adminPath.split('#')[1])
    assert.equal(stats.revenue, estimate.fare + real.fare)
    assert.equal(stats.completed, 2)
    assert.equal(stats.cancelled, 1)
    assert.equal(stats.active, 0)
    assert.equal(stats.trips, 3)
    assert.equal(stats.days.length, 7)
    assert.equal(stats.online, 5)
    assert.equal(JSON.stringify(stats).includes('LocalDriver'), false)
  })
  await t.test('riders can cancel manual trips in progress and rebook', async () => {
    const book = async () => {
      const quote = await call('/api/quote', guest, online)
      await act(guest, 'book', { ...online, quote: quote.id })
      return (await state(guest)).rides[0]
    }
    const { id } = await book()
    for (const action of ['Offered', 'Accepted', 'Arrived'])
      await act(driver, action, { id })
    assert.equal((await state(guest)).rides[0].status, 'Riding')
    await act(driver, 'cancel', { id }, 400)
    await act(guest, 'cancel', { id })
    assert.equal((await state(driver)).rides[0].status, 'Cancelled')
    const next = await book()
    assert.equal(next.status, 'Offered')
    await act(guest, 'cancel', { id: next.id })
  })
  await t.test('unrelated sockets stay quiet and history respects the cursor', async () => {
    assert.equal(unrelated, 0)
    const older = await call('/api/state?before=3', guest)
    assert.deepEqual(older.rides.map(r => r.id), [2, 1])
    assert.equal(older.nextBefore, null)
  })
  await t.test('concurrent guests book distinct rides without sharing a driver', async () => {
    const guests = await Promise.all(Array.from({ length: 8 }, () => call('/guest', null, {})))
    assert.equal(new Set(guests.map(g => g.state.user.id)).size, guests.length)
    const trips = await Promise.all(guests.map(async ({ token }) => {
      const quote = await call('/api/quote', token, trip)
      await act(token, 'book', { ...trip, quote: quote.id })
      return (await state(token)).rides[0]
    }))
    assert.equal(new Set(trips.map(r => r.id)).size, guests.length)
    const assigned = trips.map(r => r.driver).filter(Boolean)
    assert.equal(assigned.length, 4)
    assert.equal(new Set(assigned).size, assigned.length)
    await Promise.all(guests.map(({ token }, i) => act(token, 'cancel', { id: trips[i].id })))
  })
  await t.test('documentation and malformed request handling', async () => {
    const doc = await call('/openapi.json')
    assert.equal(Object.keys(doc.paths).length, 9)
    assert.equal(doc.paths['/api/payment'].post.security[0].session.length, 0)
    assert.match(await (await fetch(base + '/docs')).text(), /Dispatch API/)
    const invalid = await fetch(base + '/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{',
    })
    assert.equal(invalid.status, 400)
    assert.equal((await invalid.json()).error, 'Invalid JSON')
  })
  await t.test('accepted simulated ride has private driver chat', async () => {
    const offer = await call('/api/quote', guest, trip)
    await act(guest, 'book', { ...trip, quote: offer.id })
    const ride = (await state(guest)).rides[0]
    assert.ok(ride.simulation.duration >= 2000 && ride.simulation.duration <= 8000)
    await new Promise(resolve => setTimeout(resolve, ride.simulation.duration + 250))
    const message = { id: ride.id, message: 'Fare kitna hai?' }
    await call('/api/chat', login.token, message, 400)
    const answer = await call('/api/chat', guest, message)
    assert.ok(answer.reply.includes(String(offer.fare)))
    await act(guest, 'cancel', { id: ride.id })
    await call('/api/chat', guest, message, 400)
  })
  await t.test('security headers and independent request quotas', async () => {
    const { headers } = await fetch(base)
    assert.equal(headers.get('x-content-type-options'), 'nosniff')
    const policy = headers.get('content-security-policy')
    assert.match(policy, /tile\.openstreetmap\.org/)
    assert.match(policy, /router\.project-osrm\.org/)
    assert.match(policy, /script-src 'self'/)
    for (const path of ['/auth', '/guest']) {
      const responses = await Promise.all(Array.from({ length: 12 }, () =>
        fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(path === '/guest' ? {} : { ...full, password: 'incorrect' }) })))
      const blocked = responses.filter(r => r.status === 429)
      assert.equal(blocked.length, 11)
      assert.equal(blocked[0].headers.get('retry-after'), '60')
      assert.ok(responses.some(r => r.status === (path === '/guest' ? 200 : 400)))
    }
  })
  await t.test('recover a test payment worker without duplicating settlement', async () => {
    process.kill(health.services.payment)
    let current
    for (let n = 0; n < 60; n++) {
      await new Promise((resolve) => setTimeout(resolve, 150))
      current = await (await fetch(base + '/health')).json()
      if (current.services.payment && current.services.payment !== health.services.payment) break
    }
    assert.ok(current.services.payment)
    assert.notEqual(current.services.payment, health.services.payment)
    assert.equal((await pay(guest, 'Paid')).ref, first.ref)
  })
  assert.deepEqual(
    paid.payments.map((x) => x.outcome),
    ['Failed', 'Paid'],
  )
})

test('unmatched searches expire even after retries', () => {
  const { match } = require('./backend/shared/rules')
  const s = { users: [], rides: [] }
  const start = Date.now() - 30000
  const ride = { status: 'Searching', time: start }
  match(s, ride)
  assert.equal(ride.time, start)
  assert.equal(ride.status, 'Searching')
  ride.time = Date.now() - 120000
  match(s, ride)
  assert.equal(ride.status, 'Cancelled')
})

test('bounded history preserves checkout, active routes and lifetime earnings', async t => {
  delete require.cache[require.resolve('./backend/shared/database')]
  const dashboard = require('./backend/shared/dashboard')
  const points = Array.from({ length: 150 }, (_, i) => [23.123456 + i / 10000, 77.123456])
  const rides = Array.from({ length: 20 }, (_, i) => ({
    rider: 1, driver: 2, from: 0, to: 1, fare: 100, created: Date.now(), time: Date.now(),
    status: i === 19 ? 'Cancelled' : 'Completed', demo: false, paid: i > 0 && i < 19,
    skipped: [], pricing: { method: 'online', road: { km: 3, points } },
  }))
  const store = require('./backend/shared/database')({
    users: [{ id: 1, role: 'rider', name: 'A' }, { id: 2, role: 'driver', name: 'B', at: 1, online: true }],
    rides,
  })
  await store.ready
  const page = async (uid, before) => dashboard(await store.read({ uid, before }), uid)
  const first = await page(1)
  const bytes = obj => Buffer.byteLength(JSON.stringify(obj))
  t.diagnostic('Full history ' + bytes(dashboard(await store.read(), 1)) + ' bytes, first page ' + bytes(first) + ' bytes')
  assert.ok(bytes(first) < 10000)
  assert.equal(first.rides.length, 10)
  assert.equal(first.due.id, 1)
  assert.equal(first.due.pricing.road.points, undefined)
  assert.equal(first.nextBefore, 11)
  await store.update(s => s.rides.push({ ...rides[0], id: undefined, status: 'Riding' }))
  const second = await page(1, first.nextBefore)
  assert.equal(second.nextBefore, null)
  assert.equal(second.rides[0].pricing.road.points.length, 150)
  const finished = [...first.rides, ...second.rides.slice(1)]
  assert.equal(new Set(finished.map(r => r.id)).size, 20)
  assert.ok(finished.every(r => !('points' in r.pricing.road)))
  assert.equal((await page(2, 11)).earnings, 1800)
  const summary = await store.summary([['Stop']])
  assert.equal(summary.revenue, 1800)
  assert.equal(summary.days.at(-1).count, 21)
  assert.equal(summary.pickups[0].count, 21)
  assert.equal(summary.unpaid, 1)
  assert.equal(summary.active, 1)
  assert.equal(summary.cancelled, 1)
  await assert.rejects(store.createUser({ role: 'rider', name: 'a' }), /Name already taken/)
})

test('double booking rolls back without removing existing trip', async () => {
  delete require.cache[require.resolve('./backend/shared/database')]
  const store = require('./backend/shared/database')({
    users: [
      { id: 1, name: 'D', role: 'driver', at: 0, online: true },
      { id: 2, name: 'R', role: 'rider' },
      { id: 3, name: 'B', role: 'rider' },
    ],
    rides: [],
  })
  const ride = {
    id: 1,
    rider: 2,
    driver: 1,
    from: 0,
    to: 1,
    fare: 80,
    status: 'Accepted',
    demo: false,
    created: 1,
    time: 1,
    skipped: [],
  }
  await store.update((s) => s.rides.push(ride))
  await assert.rejects(
    store.update((s) => s.rides.push({ ...ride, id: 2, rider: 3 })),
    /UNIQUE constraint failed: rides.driver/,
  )
  await assert.rejects(
    store.update((s) => s.rides.push({ ...ride, id: 3, driver: null })),
    /UNIQUE constraint failed: rides.rider/,
  )
  assert.equal((await store.read()).rides.length, 1)
})

test('driver lease blocks competing claims and releases after failure', async () => {
  const { withLock } = require('./backend/matching-service/matching')
  const locks = new Map()
  const redis = {
    async set(key, value, options) {
      assert.equal(options.NX, true)
      if (locks.has(key)) return null
      locks.set(key, value)
      return 'OK'
    },
    async eval(script, { keys, arguments: args }) {
      if (locks.get(keys[0]) === args[0]) locks.delete(keys[0])
    },
  }
  await assert.rejects(
    withLock(redis, 'd', async () => {
      assert.equal(await withLock(redis, 'd', () => true), false)
      throw Error('rollback')
    }),
    /rollback/,
  )
  assert.equal(await withLock(redis, 'd', () => true), true)
})
test('GPS bounds and simulated ride position', async () => {
  const { nearest, position, km } = await import('./frontend/geo.mjs')
  const p = [
    ['A', 23.245, 77.377, 18, 40],
    ['B', 23.23, 77.365, 9, 64],
  ]
  assert.equal(nearest(p, { latitude: 23.23, longitude: 77.365 }), 1)
  assert.equal(nearest(p, { latitude: 28, longitude: 77 }), -1)
  assert.equal(km(p[0], p[0]), 0)
  assert.equal(
    position({ demo: true, origin: 0, from: 0, to: 1, status: 'Riding', time: 0 }, p, 9000)[4],
    52,
  )
})

test('road pricing, surge ceiling, single-use quotes and route bends', async () => {
  const { issue, redeem } = require('./backend/ride-service/fares')
  const { along } = await import('./frontend/geo.mjs')
  const users = Array.from({ length: 4 }, () => ({ role: 'driver', online: true, bot: true }))
  const s = { users, rides: [] }
  const road = {
    km: 5.1,
    points: [
      [23, 77],
      [23.01, 77],
      [23.01, 77.01],
    ],
  }
  const quote = () => issue(1, 0, 2, true, road, s)
  const q = quote()
  assert.equal(q.fare, 127)
  const booking = { from: 0, to: 2, demo: true, quote: q.id }
  assert.equal(redeem(1, { ...booking, to: 3 }), undefined)
  assert.equal(redeem(1, booking).fare, 127)
  assert.equal(redeem(1, booking), undefined)
  s.rides = Array(3).fill({ status: 'Accepted', demo: true })
  assert.equal(quote().multiplier, 1.25)
  s.rides.push({ status: 'Searching', demo: true })
  assert.equal(quote().multiplier, 1.5)
  assert.deepEqual(along(road.points, 0.5)[1], 77)
  assert.deepEqual(along(road.points, 1), road.points[2])
})

test('theme uses system defaults, manual overrides and storage events', () => {
  const vm = require('node:vm')
  const source = require('node:fs').readFileSync('public/theme.js', 'utf8')
  const events = {}
  const prefs = { matches: true, addEventListener: (key, fn) => (events[key] = fn) }
  const dataset = {}
  let saved
  const browser = {
    document: { documentElement: { dataset } },
    window: { addEventListener: (key, fn) => (events[key] = fn), dispatchEvent() { } },
    matchMedia: () => prefs,
    localStorage: { getItem: () => saved },
    Event,
  }
  vm.runInNewContext(source, browser)
  assert.equal(dataset.theme, 'dark')
  saved = 'light'
  events.storage({ key: 'dispatch-theme' })
  assert.equal(dataset.theme, 'light')
  events.change()
  assert.equal(dataset.theme, 'light')
  browser.localStorage.getItem = () => { throw Error('blocked') }
  events.change()
  assert.equal(dataset.theme, 'dark')
})
test('environment settings reject invalid ports and missing Neon configuration', () => {
  const { validate } = require('./environment/config')
  assert.doesNotThrow(() => validate({ DISPATCH_ENGINE: 'sqlite', PORT: '' }))
  assert.throws(() => validate({ PORT: '66000' }), /PORT/)
  assert.throws(() => validate({ DISPATCH_STACK: 'yes' }), /DISPATCH_STACK/)
  assert.throws(() => validate({ DISPATCH_ENGINE: 'postgres' }), /DISPATCH_DATABASE_URL/)
  assert.doesNotThrow(() => validate({
    DISPATCH_ENGINE: 'postgres',
    DISPATCH_DATABASE_URL: 'postgresql://demo@example.neon.tech/demo?sslmode=require',
    DISPATCH_STACK: '1',
    PORT: '4142'
  }))
})

test('Kafka startup skips existing topics and creates missing ones', async () => {
  const { ensureTopic } = require('./backend/matching-service/matching')
  const created = []
  let disconnected = 0
  const admin = {
    async connect() {},
    async disconnect() { disconnected++ },
    async listTopics() { return ['dispatch.search.local'] },
    async createTopics({ topics }) { created.push(...topics) },
  }
  await ensureTopic(admin, 'dispatch.search.local')
  assert.equal(created.length, 0)
  await ensureTopic(admin, 'dispatch.search.smoke')
  assert.deepEqual(created, [{ topic: 'dispatch.search.smoke', numPartitions: 1, replicationFactor: 1 }])
  admin.createTopics = async () => { throw new Error('creation denied') }
  await assert.rejects(ensureTopic(admin, 'dispatch.search.smoke'), /creation denied/)
  assert.equal(disconnected, 3)
})

test('concurrent road requests share one lookup and reuse its result', async (t) => {
  const { route } = require('./backend/ride-service/fares')
  const request = t.mock.method(globalThis, 'fetch', async () => ({
    ok: true,
    json: async () => ({ routes: [{ distance: 4200, duration: 300,
      geometry: { coordinates: [[77, 23], [77.04, 23]] } }] }),
  }))
  const a = ['A', 23, 77], b = ['B', 23, 77.04]
  const roads = await Promise.all([route(a, b), route(a, b)])
  assert.equal(roads[0].km, 4.2)
  assert.deepEqual(await route(a, b), roads[1])
  assert.equal(request.mock.callCount(), 1)
  request.mock.mockImplementation(async () => { throw Error('offline') })
  const fallback = await route(b, a)
  assert.equal(fallback.points, null)
  assert.ok(fallback.km > 0)
  assert.equal(request.mock.callCount(), 2)
})

test('demo timing, traffic and limited declines', async () => {
  const { timing, declines } = require('./backend/shared/simulation')
  const { progress } = await import('./frontend/geo.mjs')
  const r = { id: 1, created: 10, status: 'Riding', driver: 1, km: 2, skipped: [], time: 0 }
  assert.ok(timing(r).duration < timing({ ...r, km: 6 }).duration)
  assert.ok(timing(r).duration < timing({ ...r, driver: 2 }).duration)
  r.simulation = { duration: 20000, stop: 0.5 }
  assert.equal(progress(r, 9500), progress(r, 10500))
  assert.equal(progress(r, 20000), 1)
  assert.ok(progress(r, 1000) < 0.05)
  const s = { rides: [], users: [{ id: 1, bot: true, role: 'driver', online: true }] }
  r.driver = 3
  for (r.id = 1; r.id < 100 && !declines(s, r); r.id++) {}
  assert.ok(declines(s, r))
  assert.equal(declines({ ...s, users: [] }, r), false)
  assert.equal(declines(s, { ...r, skipped: [3] }), false)
})

test('driver chat handles model replies and provider outages', async () => {
  const { reply } = require('./backend/ride-service/chat')
  const r = { driver: 1, status: 'Arrived', from: 0, to: 1 }
  const args = ['Kahan ho?', r, [['Boat Club'], ['MP Nagar']], 'test']
  let sent
  const ok = async (url, options) => {
    sent = { url, options }
    return { ok: true, json: async () => ({ choices: [{ message: { content: 'Gate pe!' } }] }) }
  }
  assert.equal(await reply(...args, ok), 'Gate pe!')
  assert.equal(sent.url, 'https://api.groq.com/openai/v1/chat/completions')
  assert.equal(sent.options.headers.Authorization, 'Bearer test')
  assert.equal(JSON.parse(sent.options.body).model, process.env.DISPATCH_CHAT_MODEL || 'llama-3.3-70b-versatile')
  assert.match(await reply(...args, async () => ({ ok: false, status: 429 })), /gate pe/)
  assert.match(await reply(...args, async () => { throw Error() }), /gate pe/)
})
