const places = [
  ['Boat Club', 23.245, 77.377, 18, 40],
  ['Van Vihar', 23.23, 77.365, 9, 64],
  ['New Market', 23.236, 77.402, 40, 55],
  ['MP Nagar', 23.232, 77.43, 67, 62],
  ['Rani Kamlapati', 23.222, 77.439, 74, 79],
  ['Bhopal Junction', 23.267, 77.413, 51, 15],
  ['DB City Mall', 23.233, 77.429, 62, 52],
  ['BHEL', 23.247, 77.468, 90, 36],
]
const initial = {
  users: ['Aman', 'Neha', 'Ravi', 'Zoya'].map((name, i) => ({
    id: i + 1,
    name,
    role: 'driver',
    bot: true,
    online: true,
    at: [0, 3, 5, 1][i],
    rating: 4.9 - i * 0.1,
  })),
  rides: [],
}
function check(ok, message = 'Invalid request') {
  if (!ok) throw Object.assign(new Error(message), { status: 400 })
}
function distance(a, b) {
  const [, lat, lon] = places[a],
    [, y, x] = places[b]
  return Math.hypot((lat - y) * 111, (lon - x) * 102)
}
const active = (r) => !['Completed', 'Cancelled'].includes(r.status)
const distributed = process.env.DISPATCH_STACK === '1'
const store = require('./database')(initial)
module.exports = { ...store, places, active, check, distance, distributed }
