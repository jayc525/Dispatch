const fs = require('node:fs')
const path = require('node:path')

function validate(env) {
  const engine = env.DISPATCH_ENGINE ?? 'sqlite'
  if (!['postgres', 'sqlite'].includes(engine)) throw Error('Set DISPATCH_ENGINE to sqlite or postgres.')
  if (!['0', '1'].includes(env.DISPATCH_STACK ?? '0')) throw Error('Set DISPATCH_STACK to 0 or 1.')
  if (env.PORT && (!/^\d+$/.test(env.PORT) || +env.PORT < 1 || +env.PORT > 65535))
    throw Error('PORT must be blank or an integer from 1 to 65535.')
  if (engine === 'postgres') {
    const url = URL.parse(env.DISPATCH_DATABASE_URL || '')
    if (!url || !['postgresql:', 'postgres:'].includes(url.protocol) ||
        !url.username || !url.hostname.endsWith('.neon.tech') ||
        !['require', 'verify-full'].includes(url.searchParams.get('sslmode')))
      throw Error('Set DISPATCH_DATABASE_URL to your Neon connection string with SSL enabled.')
  }
}

function load() {
  const file = path.join(__dirname, '.env')
  try {
    fs.copyFileSync(file + '.example', file, fs.constants.COPYFILE_EXCL)
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
  }
  process.loadEnvFile(file)
  validate(process.env)
  if (process.env.DISPATCH_ENGINE !== 'postgres') delete process.env.DISPATCH_DATABASE_URL
}
module.exports = { load, validate }
