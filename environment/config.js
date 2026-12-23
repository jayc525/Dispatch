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
function secrets(env) {
  const local = env.NODE_ENV !== 'production' && env.VERCEL !== '1'
  const generate = () => require('node:crypto').randomBytes(32).toString('hex')
  const key = env.JWT_SECRET?.trim() || (local && generate())
  const adminKey = env.ADMIN_KEY?.trim() || (local && generate())
  if (!key || !adminKey || key === adminKey || key === env.DISPATCH_DATABASE_URL ||
      adminKey === env.DISPATCH_DATABASE_URL || key.length < 32 || !/^[A-Za-z0-9._~-]{32,}$/.test(adminKey))
    throw Error('Set distinct JWT_SECRET and ADMIN_KEY values of at least 32 characters. Use a URL-safe admin key.')
  return { key, adminKey }
}
module.exports = { load, validate, secrets }
