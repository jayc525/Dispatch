const { read, update, check, active, places, ready, distributed } = require('../shared/context')
const { match, recordPayment } = require('../shared/rules')
const report = require('../shared/report')
module.exports = async function ({ post, get, notify }) {
  get('/admin/summary', async (req, res) => res.json(require('./analytics')(await read(), places)))
  function advance(s, r) {
    const d = s.users.find((u) => u.id === r.driver)
    r.status = { Offered: 'Accepted', Accepted: 'Arrived', Arrived: 'Riding', Riding: 'Completed' }[
      r.status
    ]
    r.time = Date.now()
    if (r.status === 'Arrived') d.at = r.from
    if (r.status === 'Completed') {
      d.at = r.to
      if (r.pricing?.method !== 'online') recordPayment(r, 'Paid')
    }
  }
  async function tickOnce() {
    const { rides } = await read()
    if (!rides.some(active)) return

    if (distributed && !rides.some((r) => active(r) && r.status !== 'Searching')) return
    let changed = false
    await update((s) => {
      for (const r of s.rides.filter(active)) {
        const elapsed = Date.now() - r.time
        if (r.status === 'Searching') {
          if (!distributed) match(s, r)
        } else if (r.demo && elapsed > (r.status === 'Riding' ? 18000 : 6000)) {
          advance(s, r)
          changed = true
        } else if (r.status === 'Offered' && elapsed > 60000) {
          changed = true
          r.skipped.push(r.driver)
          match(s, r)
        }
      }
    })
    if (changed) notify()
  }
  let busy = false
  const tick = setInterval(async () => {
    if (busy) return
    busy = true
    try {
      await ready
      await tickOnce()
    } catch (e) {
      report(e)
    } finally {
      busy = false
    }
  }, 1000)
  tick.unref()
  get('/api/state', async (req, res) => {
    const s = await read(),
      { hash, ...user } = s.users.find((u) => u.id === req.uid)
    const rides = s.rides
      .filter((r) => [r.rider, r.driver].includes(user.id))
      .map((r) => ({
        ...r,
        driverName: s.users.find((u) => u.id === r.driver)?.name,
        riderName: s.users.find((u) => u.id === r.rider).name,
      }))
    res.json({
      now: Date.now(),
      user,
      places,
      rides,
      drivers: s.users.filter((u) => u.online).map((u) => ({ at: u.at, bot: u.bot })),
    })
  })
  const fares = require('./fares')
  post('/api/quote', async (req, res) => {
    const { from, to, demo } = req.body
    check(
      [from, to].every((i) => Number.isInteger(i) && places[i]) &&
        from !== to &&
        typeof demo === 'boolean',
    )
    const road = await fares.route(places[from], places[to])
    res.json(fares.issue(req.uid, from, to, demo, road, await read()))
  })
  post('/api/action', async (req, res) => {
    const { action, from, to, demo, id } = req.body
    await update((s) => {
      const u = s.users.find((x) => x.id === req.uid)
      const r = s.rides.find((t) => active(t) && [t.driver, t.rider].includes(u.id))
      const valid = (n) => Number.isInteger(n) && !!places[n]
      if (action === 'book') {
        check(
          u.role === 'rider' && !r && valid(from) && valid(to) && from !== to,
          'Check your route or existing booking',
        )
        const method = req.body.method ?? 'cash'
        check(['cash', 'online'].includes(method))
        const pricing = fares.redeem(req.uid, req.body)
        check(pricing, 'Quote expired or changed. Refresh the fare and try again.')
        pricing.method = method
        const t = {
          id: s.rides.length + 1,
          rider: u.id,
          from,
          to,
          demo: !!demo,
          skipped: [],
          pricing,
          fare: pricing.fare,
          created: Date.now(),
        }
        s.rides.unshift(t)
        match(s, t)
      } else {
        check(r && r.id === id, 'Ride is no longer active')
        if (action === 'cancel') {
          check(r.rider === u.id && r.status !== 'Riding')
          r.status = 'Cancelled'
        } else {
          check(r.driver === u.id)
          if (action === 'reject' && r.status === 'Offered') {
            r.skipped.push(u.id)
            match(s, r)
          } else {
            check(action === r.status)
            advance(s, r)
          }
        }
      }
    })
    notify()
    res.json({ ok: true })
  })
}
