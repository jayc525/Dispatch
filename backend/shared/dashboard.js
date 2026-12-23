const { places } = require('./context')

module.exports = function dashboard(s, uid) {
  const account = s.users.find((u) => u.id === uid)
  if (!account) throw Object.assign(new Error('Please sign in again'), { status: 401 })
  const { hash, ...user } = account
  const rides = s.rides
    .filter((r) => [r.rider, r.driver].includes(user.id))
    .map((r) => ({
      ...r,
      ...(r.demo && r.driver && !['Completed','Cancelled'].includes(r.status)
        ? { simulation: require('./simulation').timing(r) } : {}),
      driverName: s.users.find((u) => u.id === r.driver)?.name,
      riderName: s.users.find((u) => u.id === r.rider).name,
    }))
  return {
    now: Date.now(),
    user,
    places,
    rides: rides.filter(r => r.id !== s.dueId || (r.id >= s.oldest && (!s.before || r.id < s.before) && s.oldest != null)),
    due: rides.find(r => r.id === s.dueId) || null,
    nextBefore: s.nextBefore ?? null,
    earnings: s.earnings ?? 0,
    drivers: s.users.filter((u) => u.online).map((u) => ({ at: u.at, bot: u.bot })),
  }
}
