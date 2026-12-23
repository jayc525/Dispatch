module.exports = async function analytics(query, places, now = Date.now()) {
  const day = 86400000
  const offset = 19800000
  const start = (Math.floor((now + offset) / day) - 6) * day - offset
  const dates = Array.from({ length: 7 }, (_, i) => start + i * day)
  const daily = dates.map((_, i) => 'COUNT(CASE WHEN created>=? AND created<? THEN 1 END) AS day' + i)
  const pickups = places.map((_, i) => 'COUNT(CASE WHEN pickup=' + i + ' THEN 1 END) AS stop' + i)
  const [row] = await query(`SELECT COUNT(*) AS trips,
    COUNT(CASE WHEN status='Completed' THEN 1 END) AS completed,
    COUNT(CASE WHEN status='Cancelled' THEN 1 END) AS cancelled,
    COUNT(CASE WHEN status='Searching' THEN 1 END) AS waiting,
    COUNT(CASE WHEN status='Completed' AND paid=0 THEN 1 END) AS unpaid,
    COALESCE(SUM(CASE WHEN status='Completed' AND paid=1 THEN fare ELSE 0 END),0) AS revenue,
    (SELECT COUNT(*) FROM users WHERE role='driver') AS drivers,
    (SELECT COUNT(*) FROM locations WHERE online=1) AS online,
    (SELECT COUNT(*) FROM locations JOIN users ON uid=id WHERE online=1 AND bot=1) AS bots,
    ${daily.join(',')}, ${pickups.join(',')}
    FROM rides`, ...dates.flatMap(t => [t, t + day]))
  const stats = {}
  for (const key of ['trips','completed','cancelled','waiting','unpaid','revenue','drivers','online','bots'])
    stats[key] = Number(row[key])
  return {
    ...stats,
    updated: now,
    active: stats.trips - stats.completed - stats.cancelled,
    days: dates.map((t, i) => ({
      date: new Date(t + offset).toISOString().slice(0, 10),
      count: Number(row['day' + i]),
    })),
    pickups: places.map(([name], i) => ({ name, count: Number(row['stop' + i]) }))
      .sort((a, b) => b.count - a.count).slice(0, 4),
  }
}
