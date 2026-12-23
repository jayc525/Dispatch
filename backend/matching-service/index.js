const { read, searching, update, places, distributed } = require('../shared/context')
const { match } = require('../shared/rules')
module.exports = async function ({ notify }) {
  async function assign(id, uid) {
    const assigned = await update((s) => {
      const ride = s.rides.find((r) => r.id === id && r.status === 'Searching')
      if (!ride) return false
      match(s, ride, uid)
      return ride.driver === uid || ride.status === 'Cancelled'
    }, { active: true, notify })
    return assigned
  }

  if (!distributed) return
  const scope =
    process.env.DISPATCH_SMOKE === '1'
      ? 'smoke'
      : process.env.DISPATCH_ENGINE === 'postgres'
        ? 'neon'
        : 'local'
  const publish = await require('./matching').start({ read: () => read({ active: true }), assign, places, scope })
  return require('../shared/schedule')(async () => {
    const rides = await searching()
    await publish(rides)
    return rides.length ? 5000 : 30000
  })
}
