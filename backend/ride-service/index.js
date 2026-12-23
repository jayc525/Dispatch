const { timing, declines } = require('../shared/simulation')
const dashboard = require('../shared/dashboard')
const { summary, read, update, check, active, places, pending, demand, distributed, saveQuote } = require('../shared/context')
const { match, recordPayment, searchRemaining } = require('../shared/rules')
const report = require('../shared/report')
const serverless = process.env.VERCEL === '1'
module.exports = async function ({ post, get, notify }) {
  get('/admin/summary', async (req, res) => res.json(await summary(places)))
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
    const rides = await pending()
    let delay = 30000
    for (const r of rides) {
      if (r.status === 'Searching') {
        if (!distributed) delay = Math.min(delay, 5000)
        delay = Math.min(delay, searchRemaining(r.changed))
        continue
      }
      if (!r.demo && r.status !== 'Offered') continue
      const duration = r.demo ? timing(r).duration : 60000
      delay = Math.min(delay, Number(r.changed) + duration + 1 - Date.now())
    }
    if (delay > 0 && (distributed || !rides.some(r => r.status === 'Searching'))) return delay
    let changed = false
    await update((s) => {
      for (const r of s.rides.filter(active)) {
        const elapsed = Date.now() - r.time
        if (r.status === 'Searching') {
          if (!distributed || searchRemaining(r.time) <= 0) {
            match(s, r)
            if (r.status !== 'Searching') changed = true
          }
        } else if (r.demo && elapsed >= timing(r).duration) {
          if (r.status === 'Offered' && declines(s, r)) {
            r.skipped.push(r.driver)
            match(s, r)
          } else advance(s, r)
          changed = true
        } else if (r.status === 'Offered' && elapsed > 60000) {
          changed = true
          r.skipped.push(r.driver)
          match(s, r)
        }
      }
    }, { active: true, notify })
    return changed ? 50 : Math.max(delay, 500)
  }
  let ticking = null
  const reconcile = () => {
    if (!ticking) ticking = tickOnce().catch(() => {}).finally(() => { ticking = null })
    return ticking
  }
  get('/api/state', async (req, res) => {
    if (serverless) await reconcile()
    const before = req.body.before == null ? undefined : Number(req.body.before)
    check(before === undefined || (Number.isSafeInteger(before) && before > 0 && before <= 2147483647), 'Invalid history cursor')
    res.json(dashboard(await read({ uid: req.uid, before }), req.uid))
  })
  post('/api/chat', async (req, res) => {
    const { id, message } = req.body
    check(Number.isSafeInteger(id) && id > 0 && typeof message === 'string' && message.trim() && message.length <= 240)
    const { rides } = await read({ payment: id })
    const ride = rides[0]
    check(ride?.rider === req.uid && ride.demo && ['Accepted', 'Arrived', 'Riding'].includes(ride.status),
      'Chat is only available during your simulated ride.')
    await require('../shared/context').limit('chat:' + req.uid, 15)
    res.json({ reply: await require('./chat').reply(message.trim(), ride, places) })
  })
  const fares = require('./fares')
  post('/api/quote', async (req, res) => {
    const { from, to, demo } = req.body
    check(
      [from, to].every((i) => Number.isInteger(i) && places[i]) &&
        from !== to &&
        typeof demo === 'boolean',
    )
    const [road, counts] = await Promise.all([
      require('../shared/timing').measure('route', () => fares.route(places[from], places[to])),
      demand(demo),
    ])
    const quote = fares.issue(req.uid, from, to, demo, road, counts)
    if (serverless) await saveQuote(req.uid, quote)
    res.json(quote)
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
        let pricing
        if (serverless) {
          const q = s.dbQuote
          if (q && q.id === req.body.quote && q.expires > Date.now() && q.from === from && q.to === to && q.demo === demo) {
            pricing = q
          }
          fares.redeem(req.uid, req.body)
        } else {
          pricing = fares.redeem(req.uid, req.body)
        }
        check(pricing, 'Quote expired or changed. Refresh the fare and try again.')
        s.redeemedQuote = true
        pricing.method = method
        const t = {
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
          check(r.rider === u.id && (!r.demo || r.status !== 'Riding'))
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
    }, {
      active: true,
      actor: req.uid,
      notify,
      quoteUid: action === 'book' && serverless ? req.uid : undefined,
      quoteId: action === 'book' && serverless ? req.body.quote : undefined,
    })
    res.json({ ok: true })
  })
  return serverless ? reconcile : require('../shared/schedule')(tickOnce)
}
