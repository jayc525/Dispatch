const { update, check, active, places } = require('../shared/context')
module.exports = async function ({ post, notify }) {
  post('/api/action', async (req, res) => {
    const { from, online } = req.body
    await update((s) => {
      const u = s.users.find((x) => x.id === req.uid)
      const r = s.rides.find((t) => active(t) && [t.driver, t.rider].includes(u.id))
      const valid = (n) => Number.isInteger(n) && !!places[n]
      check(u.role === 'driver' && !r && valid(from) && typeof online === 'boolean')
      u.online = online
      u.at = from
    }, { active: true, actor: req.uid, location: true, notify })
    res.json({ ok: true })
  })
}
