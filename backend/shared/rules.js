const { distance, active, distributed } = require('./context')
function match(s, r, uid) {
  if (distributed && !uid) {
    r.driver = null
    r.origin = null
    r.status = 'Searching'
    r.time = Date.now()
    return
  }
  const score = (d) => distance(d.at, r.from) - d.rating * 0.3
  const d = s.users
    .filter(
      (u) =>
        (!uid || u.id === uid) &&
        u.role === 'driver' &&
        u.online &&
        !r.skipped.includes(u.id) &&
        !s.rides.some((t) => active(t) && t.driver === u.id) &&
        u.bot === r.demo,
    )
    .sort((a, b) => score(a) - score(b))[0]
  r.origin = d?.at
  r.driver = d?.id
  r.status = d ? 'Offered' : 'Searching'
  r.time = Date.now()
}
function recordPayment(r, outcome) {
  const attempt = { ref: 'SIM-' + require('node:crypto').randomUUID(), outcome, time: Date.now() }
  r.payments.push(attempt)
  r.paid = outcome === 'Paid'
  return attempt
}

module.exports = { match, recordPayment }
