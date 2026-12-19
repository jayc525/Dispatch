const { update, check } = require('../shared/context')
const { recordPayment } = require('../shared/rules')
module.exports = async function ({ post, notify }) {
  post('/api/payment', async (req, res) => {
    const { id, outcome } = req.body
    check(Number.isInteger(id) && id > 0)
    check(['Paid', 'Failed'].includes(outcome))
    const result = await update((s) => {
      const ride = s.rides.find((x) => x.id === id && x.rider === req.uid)
      check(ride?.status === 'Completed' && ride.pricing?.method === 'online', 'No eligible ride')
      if (ride.paid) return ride.payments.find((x) => x.outcome === 'Paid')
      return recordPayment(ride, outcome)
    }, { payment: id })
    notify()
    res.json(result)
  })
}
