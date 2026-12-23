const profiles = {
  1: { name: 'Aman', label: 'Quick to accept', min: 2, range: 2, hello: 'On my way!' },
  2: { name: 'Neha', label: 'Easy-going', min: 4, range: 4, speed: 1.4, hello: 'On my way. See you soon!' },
  3: { name: 'Ravi', label: 'Selective', min: 5, range: 3, hello: 'Heading over now.' },
  4: { name: 'Zoya', label: 'Patient at pickup', min: 3, range: 4, hello: 'On my way. Take your time!' },
}

// Stable across workers, polling and page reloads.
function sample(r, salt) {
  let x = (Number(r.created) + r.id * 31 + salt * 7919) | 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}
function timing(r) {
  const driver = profiles[r.driver] || profiles[1]
  const km = Number(r.km ?? r.pricing?.road?.km) || 3
  const seconds = {
    Offered: driver.min + sample(r, 1) * driver.range,
    Accepted: r.origin === (r.from ?? r.pickup) ? 1 : (5 + sample(r, 2) * 4) * (driver.speed || 1),
    Arrived: (r.driver === 4 ? 6 : 4) + sample(r, 3) * 2,
    Riding: (12 + 3 * km) * (driver.speed || 1),
  }[r.status]
  const traffic = r.status === 'Riding' && sample(r, 4) < 0.4
  return {
    duration: Math.round(seconds * 1000),
    stop: traffic ? 0.35 + sample(r, 5) * 0.3 : null,
    personality: driver.label,
    hello: driver.hello,
  }
}
function declines(s, r) {
  return r.driver === 3 && !r.skipped.length && sample(r, 6) < 0.3 &&
    s.users.some(d => d.bot && d.online && d.role === 'driver' && d.id !== r.driver &&
      !s.rides.some(t => t.driver === d.id && !['Completed', 'Cancelled'].includes(t.status)))
}
module.exports = { timing, declines, profiles }
