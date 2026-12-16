const { read, update, places, distributed } = require('../shared/context')
const { match } = require('../shared/rules')
module.exports = async function ({ notify }) {
  async function assign(id, uid) {
    const assigned = await update((s) => {
      const ride = s.rides.find((r) => r.id === id && r.status === 'Searching')
      if (!ride) return false
      match(s, ride, uid)
      return ride.driver === uid
    })
    if (assigned) notify()
    return assigned
  }

  if (!distributed) return
  const scope =
    process.env.DISPATCH_SMOKE === '1'
      ? 'smoke'
      : process.env.DISPATCH_ENGINE === 'postgres'
        ? 'neon'
        : 'local'
  const publish = await require('./matching').start({ read, assign, places, scope })
  let busy = false
  setInterval(async () => {
    if (busy) return
    busy = true
    try {
      await publish((await read()).rides)
    } catch (e) {
      require('../shared/report')(e)
    } finally {
      busy = false
    }
  }, 1000)
}
