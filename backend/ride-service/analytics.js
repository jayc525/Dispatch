module.exports = function analytics({ users, rides }, places, now = Date.now()) {
  const drivers = users.filter((u) => u.role === 'driver')
  const completed = rides.filter((r) => r.status === 'Completed')
  const paid = completed.filter((r) => r.paid)
  const cancelled = rides.filter((r) => r.status === 'Cancelled').length
  const day = (t) => new Date(t + 19800000).toISOString().slice(0, 10)
  const days = Array.from({ length: 7 }, (_, i) => ({
    date: day(now - (6 - i) * 86400000),
    count: 0,
  }))
  const pickups = places.map(([name]) => ({ name, count: 0 }))
  for (const ride of rides) {
    const bucket = days.find((d) => d.date === day(ride.created))
    if (bucket) bucket.count++
    if (pickups[ride.from]) pickups[ride.from].count++
  }
  return {
    updated: now,
    days,
    pickups: pickups.sort((a, b) => b.count - a.count).slice(0, 4),
    trips: rides.length,
    completed: completed.length,
    cancelled,
    active: rides.length - completed.length - cancelled,
    waiting: rides.filter((r) => r.status === 'Searching').length,
    revenue: paid.reduce((sum, r) => sum + r.fare, 0),
    unpaid: completed.length - paid.length,
    drivers: drivers.length,
    online: drivers.filter((d) => d.online).length,
    bots: drivers.filter((d) => d.bot && d.online).length,
  }
}
