const express = require('express')
if (require.main === module && process.env.DISPATCH_SMOKE !== '1') {
  try {
    const config = require('./environment/config')
    if (process.env.DISPATCH_CONTAINER === '1') config.validate(process.env)
    else config.load()
  } catch (error) {
    console.error('Check environment/.env:', error.message)
    process.exit(1)
  }
}
const app = require('./backend/api-gateway')
const pg = process.env.DISPATCH_ENGINE === 'postgres'
async function stop(code) {
  await app.shutdown()
  process.exit(code)
}
function listen(port) {
  const container = process.env.DISPATCH_CONTAINER === '1'
  const server = app.listen(port, container ? '0.0.0.0' : '127.0.0.1', () => {
    app.attach(server)
    const url = 'http://127.0.0.1:' + server.address().port
    console.log('Dispatch ready', url, pg ? '[PostgreSQL]' : '[SQLite]')
    if (!container && !process.env.DISPATCH_SMOKE && process.env.NODE_ENV !== 'production' && !process.env.VERCEL)
      console.log('Private dashboard (keep this link private)', url + app.adminPath)
    console.log('API reference', url + '/docs')
    if (process.argv.includes('--open'))
      require('node:child_process').execFile('explorer.exe', [url])
  })
  server.once('error', (e) => (e.code === 'EADDRINUSE' && port ? listen(0) : stop(1)))
}
if (require.main === module) {
  process.on('SIGINT', () => stop(0))
  process.on('SIGTERM', () => stop(0))
  app.ready
    .then(() => listen(process.env.DISPATCH_SMOKE === '1' ? 0 : Number(process.env.PORT) || (pg ? 4142 : 4141)))
    .catch(() => stop(1))
}
module.exports = app

