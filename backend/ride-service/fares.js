const { randomUUID } = require('node:crypto')
const cache = new Map()
let nextRequest = 0
let redis, connecting
function sharedCache() {
  if (process.env.DISPATCH_STACK !== '1') return
  if (!redis) {
    redis = require('redis').createClient({
      url: process.env.DISPATCH_REDIS_URL || 'redis://127.0.0.1:16379', disableOfflineQueue: true,
      socket: { connectTimeout: 1000 },
    })
    redis.on('error', () => {})
    connecting = redis.connect().catch(() => {})
  }
  return redis.isReady ? redis : undefined
}
async function cachedRoad(key) {
  if (process.env.DISPATCH_STACK !== '1') return
  sharedCache()
  try {
    const raw = await Promise.race([
      connecting.then(() => redis.isReady ? redis.get(key) : null),
      new Promise(resolve => setTimeout(resolve, 80)),
    ])
    if (!raw) return
    const road = JSON.parse(raw)
    if (Number.isFinite(road.km) && road.km > 0 && Array.isArray(road.points) &&
        road.points.length >= 2 && road.points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)))
      return road
  } catch {
    // Route lookup can continue without the shared cache.
  }
}
function route(a, b) {
  const key = ['dispatch:road:v1', a[1], a[2], b[1], b[2]].join(':')
  if (cache.get(key)?.expires > Date.now()) return cache.get(key).result
  const direct = { km: Math.hypot((a[1] - b[1]) * 111, (a[2] - b[2]) * 102), points: null }
  if (process.env.DISPATCH_TEST === '1' || a === b) return Promise.resolve(direct)
  const entry = { expires: Date.now() + 3600000 }
  entry.result = (async () => {
    const hit = await cachedRoad(key)
    if (hit) return hit
    const wait = Math.max(0, nextRequest - Date.now())
    if (wait > 1100) {
      entry.expires = Date.now() + 3000
      return direct
    }
    nextRequest = Date.now() + wait + 1100
    if (wait) await new Promise(resolve => setTimeout(resolve, wait))
    try {
      const url =
        'https://router.project-osrm.org/route/v1/driving/' +
        a[2] +
        ',' +
        a[1] +
        ';' +
        b[2] +
        ',' +
        b[1] +
        '?overview=full&geometries=geojson'
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) })
      if (!res.ok) throw Error()
      const path = (await res.json()).routes[0]
      const points = path.geometry.coordinates.map(([x, y]) => [y, x])
      if (points.length < 2 || !(path.distance > 0)) throw Error()
      const road = { points, km: path.distance / 1000, min: Math.ceil(path.duration / 60) }
      sharedCache()?.set(key, JSON.stringify(road), { EX: 3600 }).catch(() => {})
      return road
    } catch {
      entry.expires = Date.now() + 15000
      return direct
    }
  })()
  cache.set(key, entry)
  return entry.result
}
function price(s, demo, km) {
  const demand = s.demand ?? s.rides.filter(
    (r) => r.demo === demo && !['Completed', 'Cancelled'].includes(r.status),
  ).length
  const supply = s.supply ?? s.users.filter((u) => u.role === 'driver' && u.online && u.bot === demo).length
  const load = (demand + 1) / Math.max(1, supply)
  const multiplier = load > 1 ? 1.5 : load > 0.75 ? 1.25 : 1
  const distanceFee = Math.round(km * 16)
  const fare = Math.round((45 + distanceFee) * multiplier)
  return { base: 45, distanceFee, multiplier, extra: fare - 45 - distanceFee, fare }
}
const quotes = new Map()
function issue(uid, from, to, demo, road, state) {
  const q = {
    id: randomUUID(),
    uid,
    from,
    to,
    demo,
    road,
    ...price(state, demo, road.km),
    expires: Date.now() + 60000,
  }
  quotes.set(uid, q)
  return q
}
function redeem(uid, { from, to, demo, quote }) {
  const q = quotes.get(uid)
  if (
    q &&
    q.id === quote &&
    q.expires > Date.now() &&
    q.from === from &&
    q.to === to &&
    q.demo === demo
  ) {
    quotes.delete(uid)
    return q
  }
}
module.exports = { route, price, issue, redeem }
