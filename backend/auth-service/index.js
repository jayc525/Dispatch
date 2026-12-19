const dashboard = require('../shared/dashboard')
const { update, check, credentials, read } = require('../shared/context')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
module.exports = async function ({ post, key }) {
  post('/guest', async (req, res) => {
    const state = await update((s) => {
      const id = (s.users.at(-1)?.id ?? 0) + 1
      s.users.push({ id, name: 'Guest ' + id, role: 'rider' })
      return dashboard(s, id)
    }, { create: true })
    res.json({ state, token: jwt.sign({ id: state.user.id }, key, { expiresIn: '12h' }) })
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
    let state
    if (signup) {
      check(['rider', 'driver'].includes(role))
      const hash = await bcrypt.hash(password, 10)
      state = await update((s) => {
        check(!s.users.some(x => x.name.toLowerCase() === name.toLowerCase()), 'Name already taken')
        const id = (s.users.at(-1)?.id ?? 0) + 1
        s.users.push({ id, name, role, hash, at: 2, rating: 5, online: false, bot: false })
        return dashboard(s, id)
      }, { create: true, name })
    } else {
      const user = await credentials(name)
      check(user?.hash && await bcrypt.compare(password, user.hash),
        'Name or password incorrect. New here? Choose Create an account.')
      state = dashboard(await read({ uid: user.id }), user.id)
    }
    res.json({ state, token: jwt.sign({ id: state.user.id }, key, { expiresIn: '12h' }) })
  })
}
