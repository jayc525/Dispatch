const { update, check } = require('../shared/context')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
module.exports = async function ({ post, key }) {
  post('/guest', async (req, res) => {
    const id = await update((s) => {
      const id = s.users.length + 1
      s.users.push({ id, name: 'Guest ' + id, role: 'rider' })
      return id
    })
    res.json({ token: jwt.sign({ id }, key, { expiresIn: '12h' }) })
  })
  post('/auth', async (req, res) => {
    const { password, role, signup = false } = req.body
    check(typeof signup === 'boolean', 'Invalid registration flag')
    const name = typeof req.body.name === 'string' ? req.body.name.trim().replace(/ +/g, ' ') : ''
    check(!/^guest [0-9]+$/i.test(name), 'This name is reserved for guest rides')
    check(
      typeof name === 'string' && /^[a-z0-9_ ]{3,48}$/i.test(name),
      'Use 3–48 letters, numbers, spaces or underscores',
    )
    check(
      typeof password === 'string' && password.length >= 8 && Buffer.byteLength(password) <= 72,
      'Use 8–72 bytes for the password',
    )
    const id = await update((s) => {
      let u = s.users.find((x) => x.name.toLowerCase() === name.toLowerCase())
      if (signup) {
        check(!u, 'Name already taken')
        check(['rider', 'driver'].includes(role))
        u = {
          id: s.users.length + 1,
          name,
          role,
          hash: bcrypt.hashSync(password, 10),
          at: 2,
          rating: 5,
          online: false,
          bot: false,
        }
        s.users.push(u)
      } else
        check(
          u?.hash && bcrypt.compareSync(password, u.hash),
          'Name or password incorrect. New here? Choose Create an account.',
        )
      return u.id
    })
    res.json({ token: jwt.sign({ id }, key, { expiresIn: '12h' }) })
  })
}
