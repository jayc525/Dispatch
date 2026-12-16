const { randomUUID } = require('node:crypto')
const cache = new Map()
let nextRequest = 0
function route(a, b) {
  const key = a[0] + '>' + b[0]
  if (cache.get(key)?.expires > Date.now()) return cache.get(key).result
  const direct = { km: Math.hypot((a[1] - b[1]) * 111, (a[2] - b[2]) * 102), points: null }
  if (process.env.DISPATCH_TEST === '1' || a === b) return Promise.resolve(direct)
  const wait = Math.max(0, nextRequest - Date.now())
  if (wait > 3000) return Promise.resolve(direct)
  nextRequest = Date.now() + wait + 1100
  const entry = { expires: Date.now() + 3600000 }
  entry.result = (async () => {
    await new Promise((resolve) => setTimeout(resolve, wait))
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
      const res = await fetch(url, { signal: AbortSignal.timeout(5500) })
      if (!res.ok) throw Error()
      const path = (await res.json()).routes[0]
      const points = path.geometry.coordinates.map(([x, y]) => [y, x])
      if (points.length < 2 || !(path.distance > 0)) throw Error()
      return { points, km: path.distance / 1000, min: Math.ceil(path.duration / 60) }
    } catch {
      entry.expires = Date.now() + 15000
      return direct
    }
  })()
  cache.set(key, entry)
  return entry.result
}
function price(s, demo, km) {
  const active = s.rides.filter(
    (r) => r.demo === demo && !['Completed', 'Cancelled'].includes(r.status),
  )
  const supply = s.users.filter((u) => u.role === 'driver' && u.online && u.bot === demo).length
  const load = (active.length + 1) / Math.max(1, supply)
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
