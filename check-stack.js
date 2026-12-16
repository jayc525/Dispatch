const { spawn } = require('node:child_process')
const { io } = require('socket.io-client')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { setTimeout: wait } = require('node:timers/promises')
const child = spawn(process.execPath, ['server.js'], {
  env: {
    ...process.env,
    DISPATCH_ENGINE: 'sqlite',
    DISPATCH_DB: ':memory:',
    DISPATCH_DATABASE_URL: '',
    DISPATCH_STACK: '1',
    DISPATCH_SMOKE: '1',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let socket
async function check() {
  const url = await new Promise((resolve, reject) => {
    let log = ''
    child.stdout.on('data', (data) => {
      log += data
      const found = log.match(/Dispatch ready (http:\/\/127\.0\.0\.1:\d+) /)
      if (found) resolve(found[1])
    })
    child.on('exit', () => reject(Error('Test server stopped during startup')))
    child.on('error', reject)
  })
  const { token } = await (await fetch(url + '/guest', { method: 'POST' })).json()
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }
  socket = io(url, { auth: { token } })
  await once(socket, 'connect')
  let events = 0
  socket.on('refresh', () => events++)
  const trip = { from: 0, to: 3, demo: true }
  const quote = await (
    await fetch(url + '/api/quote', { method: 'POST', headers, body: JSON.stringify(trip) })
  ).json()
  const response = await fetch(url + '/api/action', {
    method: 'POST',
    headers,
    body: JSON.stringify({ action: 'book', ...trip, quote: quote.id }),
  })
  assert.equal(response.status, 200)
  for (let n = 0; n < 60; n++) {
    const { rides } = await (await fetch(url + '/api/state', { headers })).json()
    if (rides[0]?.driver === 1 && events >= 2) {
      console.log('PASS: Kafka search, Redis GEO and driver lock, Socket.IO updates')
      return
    }
    await wait(500)
  }
  throw Error('Driver assignment or Socket.IO notification timed out')
}
Promise.race([
  check(),
  wait(60000, null, { ref: false }).then(() => {
    throw Error('Service test timed out')
  }),
])
  .catch((err) => {
    console.error(err.message)
    process.exitCode = 1
  })
  .finally(() => {
    socket?.disconnect()
    child.kill()
  })
