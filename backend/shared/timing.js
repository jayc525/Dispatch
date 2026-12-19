const { AsyncLocalStorage } = require('node:async_hooks')
const requests = new AsyncLocalStorage()

async function measure(name, fn) {
  const stats = requests.getStore()
  if (!stats) return fn()
  const start = performance.now()
  try {
    return await fn()
  } finally {
    stats[name] = (stats[name] || 0) + Math.round(performance.now() - start)
  }
}

module.exports = { requests, measure }
