module.exports = async ({ post, key }) => {
  const jwt = require('jsonwebtoken')
  post('subscribe', async ({ body }, res) => {
    const claims = jwt.verify(body.token, key, { algorithms: ['HS256'] })
    if (!Number.isInteger(claims.id) || !claims.exp) throw Error('Invalid session')
    res.json({ id: claims.id, expires: claims.exp * 1000 })
  })
}
