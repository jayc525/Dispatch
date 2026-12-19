// Coalesce events while a scan is in flight. Periodic reconciliation covers missed events.
module.exports = function schedule(scan) {
  let timer, busy = false, again = false
  async function wake() {
    if (busy) {
      again = true
      return
    }
    clearTimeout(timer)
    busy = true
    let delay = 5000
    try {
      delay = await scan()
    } catch (error) {
      require('./report')(error)
    } finally {
      busy = false
      timer = setTimeout(wake, again ? 0 : delay).unref()
      again = false
    }
  }
  wake()
  return wake
}
