module.exports = async ({ post, key }) => {
  const jwt = require('jsonwebtoken')
  const subscribers = new Map()
  post('subscribe', async ({ body }, res) => {
    const claims = jwt.verify(body.token, key)
    subscribers.set(body.id, claims.exp)
    res.json({ ok: true })
  })
  post('unsubscribe', async ({ body }, res) => {
    subscribers.delete(body.id)
    res.json({ ok: true })
  })
  post('refresh', async (req, res) => {
    const ids = []
    for (const [id, expires] of subscribers) {
      if (expires * 1000 > Date.now()) ids.push(id)
      else subscribers.delete(id)
    }
    res.json(ids)
  })
}
