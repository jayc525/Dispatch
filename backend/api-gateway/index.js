const express = require('express')
const jwt = require('jsonwebtoken')
const { fork } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const serverless = process.env.VERCEL === '1'
const { key, adminKey } = require('../../environment/config').secrets(process.env)
const app = express()
const stack = process.env.DISPATCH_STACK === '1'
const sockets = stack || process.env.DISPATCH_SOCKET === '1'
const pg = process.env.DISPATCH_ENGINE === 'postgres'
const temporary = !pg && process.env.DISPATCH_DB === ':memory:'
const dir = temporary ? fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'dispatch-')) : null
const children = new Map()
const handlers = new Map()
const loaders = serverless
  ? {
      auth: () => require('../auth-service'),
      ride: () => require('../ride-service'),
      location: () => require('../location-service'),
      payment: () => require('../payment-service'),
      matching: () => require('../matching-service'),
      notification: () => require('../notification-service'),
    }
  : null
const names = ['auth', 'ride', 'location', 'payment', 'matching', 'notification']
let io,
  closing = false,
  started = false
const failures = new Map()
app.adminPath = '/admin#' + adminKey
function recover(name) {
  if (!started || closing) return
  const recent = (failures.get(name) || []).filter((t) => Date.now() - t < 60000)
  if (recent.length >= 4) {
    console.error(name + ' restart limit reached. Restart Dispatch.')
    return
  }
  const delay = 500 * 2 ** recent.length
  failures.set(name, [...recent, Date.now()])
  setTimeout(() => {
    if (closing) return
    spawn(name)
      .then(() => {
        console.log(name + ' service restored')
        if (name === 'notification')
          for (const socket of io?.sockets.sockets.values() || []) socket.conn.close()
      })
      .catch(() => {})
  }, delay)
}
const unavailable = () => Object.assign(Error('Service unavailable'), { status: 503 })
async function call(name, route, body = {}, uid, method = 'POST', metrics) {
  if (serverless) {
    const service = handlers.get(name)
    if (!service?.ready) throw unavailable()
    if (route === 'ping') return process.pid
    const fn = service.routes.get(method + route)
    if (!fn) throw Error('Unknown route')
    const timings = {}
    let output
    try {
      await require('../shared/timing').requests.run(timings, () =>
        fn({ body, uid }, { json: (data) => { output = data } }),
      )
    } catch (e) {
      if (metrics) Object.assign(metrics, timings)
      if (e.status) throw e
      if (name !== 'notification') require('../shared/report')(e)
      throw Object.assign(Error('Service error'), { status: 500 })
    }
    if (metrics) Object.assign(metrics, timings)
    return output
  }
  const worker = children.get(name)
  if (!worker?.ready) return Promise.reject(unavailable())
  return new Promise((resolve, reject) => {
    const id = require('node:crypto').randomUUID()
    const timer = setTimeout(() => finish(unavailable()), route === 'ping' ? 3000 : 45000)
    function finish(error, data, timings) {
      if (metrics && timings) Object.assign(metrics, timings)
      clearTimeout(timer)
      worker.pending.delete(id)
      if (error) reject(error)
      else resolve(data)
    }
    worker.pending.set(id, finish)
    worker.child.send({ id, route, method, body, uid }, (err) => {
      if (err) finish(unavailable())
    })
  })
}
async function spawn(name, schemaReady = started) {
  if (serverless) {
    const routes = new Map()
    const register = (verb) => (route, handler) => routes.set(verb + route, handler)
    if (name !== 'notification') await require('../shared/context').ready
    await loaders[name]()({
      post: register('POST'),
      get: register('GET'),
      notify: () => {},
      key: ['auth', 'notification'].includes(name) ? key : null,
    })
    handlers.set(name, { routes, ready: true })
    return
  }
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    delete env.JWT_SECRET
    delete env.ADMIN_KEY
    if (name !== 'ride') delete env.GROQ_API_KEY
    if (dir) {
      env.DISPATCH_DB = path.join(dir, 'test.db')
      env.DISPATCH_TEST = '1'
    }
    if (name === 'notification') delete env.DISPATCH_DATABASE_URL
    const child = fork(path.join(__dirname, '../shared/worker.js'), [name], { env })
    const worker = { child, pending: new Map(), ready: false }
    children.set(name, worker)
    child.once('error', reject)
    child.once('exit', () => {
      worker.ready = false
      for (const finish of worker.pending.values()) finish(unavailable())
      if (!closing) console.error(name + ' service stopped')
      recover(name)
      reject(unavailable())
    })
    child.on('message', (msg) => {
      if (msg.event === 'ready') {
        worker.ready = true
        resolve()
        return
      }
      if (msg.event === 'refresh') {
        for (const service of ['ride', 'matching']) {
          const target = children.get(service)
          if (target?.ready && target.child.connected) target.child.send({ wake: true }, () => {})
        }
        if (io && msg.users?.length) io.to(msg.users.map(id => 'user:' + id)).emit('refresh')
        return
      }
      const err = msg.error ? Object.assign(Error(msg.error), { status: msg.status }) : null
      worker.pending.get(msg.id)?.(err, msg.data, msg.timings)
    })
    child.send({ init: true, schemaReady, key: ['auth', 'notification'].includes(name) ? key : null })
  })
}
async function startServices() {
  // One worker commits schema changes before any other worker opens the database.
  await spawn('auth', false)
  await Promise.all(names.filter(name => name !== 'auth').map(name => spawn(name, true)))
  started = true
}
app.ready = startServices()
app.shutdown = async () => {
  if (closing) return
  closing = true
  io?.close()
  await Promise.all(
    [...children.values()].map(
      ({ child }) =>
        new Promise((resolve) => {
          if (child.exitCode !== null || child.signalCode) return resolve()
          child.once('exit', resolve)
          child.kill()
        }),
    ),
  )
  if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
}
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next)
app.use(require('helmet')({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org'],
      connectSrc: ["'self'", 'https://router.project-osrm.org'],
      frameAncestors: ["'none'"],
      upgradeInsecureRequests: serverless || process.env.NODE_ENV === 'production' ? [] : null,
    },
  },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}))
app.disable('x-powered-by')
app.use((req, res, next) => app.ready.then(() => next(), next))
app.use((req, res, next) => {
  const start = performance.now()
  const writeHead = res.writeHead
  res.writeHead = function (...args) {
    const ms = performance.now() - start
    const parts = Object.entries(res.locals.metrics || {})
    res.setHeader('Server-Timing', [
      'dispatch;dur=' + ms.toFixed(1),
      ...parts.map(([name, duration]) => name + ';dur=' + duration),
    ].join(', '))
    if (ms >= 500 && req.route) console.warn('Slow request', req.method, req.route.path,
      Math.round(ms), 'ms', ...parts.map(([name, duration]) => name + '=' + duration + 'ms'))
    return writeHead.apply(this, args)
  }
  next()
})
app.use(express.json({ limit: '8kb' }))
app.use((req, res, next) => {
  if (req.method === 'POST' && (!req.body || Array.isArray(req.body)))
    return res.status(400).json({ error: 'Expected a JSON object' })
  if (req.path.startsWith('/api/') || req.method === 'POST') res.set('Cache-Control', 'no-store')
  next()
})
require('./static')(app, sockets)
require('./docs')(app)
app.get('/admin', (req, res) => res.sendFile(path.resolve(__dirname, '../../public/index.html')))
app.get(
  '/admin/summary',
  wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (req.get('authorization') !== 'Bearer ' + adminKey)
      return res.status(403).json({ error: 'Use your private dashboard link to sign in.' })
    res.json(await call('ride', '/admin/summary', {}, null, 'GET'))
  }),
)
app.get(
  '/health',
  wrap(async (req, res) => {
    const services = Object.fromEntries(
      await Promise.all(
        names.map(async (name) => [name, await call(name, 'ping').catch(() => null)]),
      ),
    )
    const offline = names.filter((n) => !services[n])
    res
      .status(offline.length ? 503 : 200)
      .json({
        offline,
        gateway: process.pid,
        services,
        database: pg ? 'PostgreSQL' : 'SQLite',
        stack,
      })
  }),
)
app.use('/api', (req, res, next) => {
  try {
    const match = /^Bearer ([^ ]+)$/i.exec(req.headers.authorization || '')
    if (!match) throw Error()
    req.uid = jwt.verify(match[1], key, { algorithms: ['HS256'] }).id
  } catch {
    return res.status(401).json({ error: 'Please sign in again' })
  }
  next()
})
function forward(name, route) {
  return wrap(async (req, res) => {
    const target = route === '/api/action' && req.body?.action === 'location' ? 'location' : name
    res.locals.metrics = {}
    const body = route === '/api/state' ? { before: req.query.before } : req.body
    let uid = req.uid
    if (target === 'auth') {
      const ip = (serverless && req.get('x-vercel-forwarded-for')) || req.ip
      uid = require('node:crypto').createHmac('sha256', key).update(route + ':' + ip).digest('hex')
    }
    res.json(await call(target, route, body, uid, req.method, res.locals.metrics))
  })
}
for (const route of ['/guest', '/auth']) app.post(route, forward('auth', route))
app.get('/api/state', forward('ride', '/api/state'))
for (const route of ['/api/quote', '/api/action']) app.post(route, forward('ride', route))
app.post('/api/chat', forward('ride', '/api/chat'))
app.post('/api/payment', forward('payment', '/api/payment'))
app.use((err, req, res, next) => {
  const status = err.status || 500
  if (status === 429) res.set('Retry-After', '60')
  if (status === 503) res.set('Retry-After', '3')
  const message =
    err.type === 'entity.parse.failed'
      ? 'Invalid JSON'
      : status === 503
        ? 'Service unavailable. Check ride status before retrying.'
        : status >= 500
          ? 'Server error'
          : err.message
  res.status(status).json({ error: message })
})
app.attach = (server) => {
  if (!sockets) return
  io = new (require('socket.io').Server)(server)
  io.use(async (socket, next) => {
    try {
      const { id, expires } = await call('notification', 'subscribe', { token: socket.handshake.auth.token })
      socket.data.uid = id
      socket.data.expires = expires
      next()
    } catch {
      next(Error('Sign in required'))
    }
  })
  io.on('connection', socket => {
    socket.join('user:' + socket.data.uid)
    const timer = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.expires - Date.now()))
    socket.once('disconnect', () => clearTimeout(timer))
  })
  console.log(stack ? 'Redis + Kafka + Socket.IO enabled' : 'Socket.IO enabled')
}
module.exports = app
