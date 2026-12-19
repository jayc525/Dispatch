const { places } = require('./context')

module.exports = function dashboard(s, uid) {
  const { hash, ...user } = s.users.find((u) => u.id === uid)
  const rides = s.rides
    .filter((r) => [r.rider, r.driver].includes(user.id))
    .map((r) => ({
      ...r,
      driverName: s.users.find((u) => u.id === r.driver)?.name,
      riderName: s.users.find((u) => u.id === r.rider).name,
    }))
  return {
    now: Date.now(),
    user,
    places,
    rides,
    drivers: s.users.filter((u) => u.online).map((u) => ({ at: u.at, bot: u.bot })),
  }
}
