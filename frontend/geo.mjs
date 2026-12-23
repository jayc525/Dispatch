export function km(a, b) {
  return Math.hypot((a[1] - b[1]) * 111, (a[2] - b[2]) * 102)
}
export function nearest(places, coords) {
  const here = ['', coords.latitude, coords.longitude]
  const distances = places.map((p) => km(p, here))
  const closest = Math.min(...distances)
  return closest <= 5 ? distances.indexOf(closest) : -1
}
export function progress(r, now) {
  if (r.status === 'Offered') return 0
  if (r.status === 'Arrived') return 1
  const duration = r.simulation?.duration || (r.status === 'Riding' ? 18000 : 6000)
  const stop = r.simulation?.stop
  const pause = stop ? Math.min(1800, duration * 0.1) : 0
  const moving = duration - pause
  const elapsed = now - r.time
  const waited = stop ? Math.max(0, Math.min(pause, elapsed - moving * stop)) : 0
  const t = Math.max(0, Math.min(1, (elapsed - waited) / moving))
  return t * t * (3 - 2 * t)
}
export function position(r, p, now) {
  if (!r?.demo || r.origin == null) return null
  const riding = r.status === 'Riding'
  const a = p[riding ? r.from : r.origin],
    b = p[riding ? r.to : r.from]
  const t = progress(r, now)
  return a.map((v, i) => (i ? v + (b[i] - v) * t : 'Car'))
}
export function along(points, t) {
  const lengths = [0]
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [c, d] = points[i]
    lengths.push(lengths[i - 1] + Math.hypot((a - c) * 111, (b - d) * 102))
  }
  const distance = lengths.at(-1) * Math.min(1, Math.max(0, t))
  const i = Math.max(
    1,
    lengths.findIndex((n) => n >= distance),
  )
  const part = (distance - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1)
  return points[i].map((v, j) => points[i - 1][j] + part * (v - points[i - 1][j]))
}
