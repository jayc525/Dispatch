const name = process.argv[2]
let wake
const routes = new Map()
const register = (path) => (route, handler) => routes.set(path + route, handler)
const notify = (users) => process.send({ event: 'refresh', users })
const report = require('./report')
process.on('disconnect', () => process.exit(0))
process.on('message', async (message) => {
  const { id, route, method, body, uid } = message
  try {
    if (message.init) {
      process.env.DISPATCH_SCHEMA_READY = message.schemaReady ? '1' : '0'
      if (name !== 'notification') await require('./context').ready
      wake = await require('../' + name + '-service')({
        post: register('POST'),
        get: register('GET'),
        notify,
        key: message.key,
      })
      process.send({ event: 'ready' })
      return
    }
    if (message.wake) return wake?.()
    if (route === 'ping') return process.send({ id, data: process.pid })
    const fn = routes.get(method + route)
    if (!fn) throw Error('Unknown route')
    const timings = {}
    await require('./timing').requests.run(timings, () =>
      fn({ body, uid }, { json: (data) => process.send({ id, data, timings }) }),
    )
  } catch (e) {
    if (message.init) {
      report(e)
      process.exit(1)
    }
    if (!e.status && name !== 'notification') report(e)
    process.send({ id, status: e.status || 500, error: e.status ? e.message : 'Service error' })
  }
})
