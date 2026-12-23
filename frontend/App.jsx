import ThemeToggle from './ThemeToggle.jsx'
import Admin from './Admin.jsx'
import { Checkout, History, methodName } from './Payments.jsx'
import DriverChat from './DriverChat.jsx'
import City from './City.jsx'
import { nearest, km } from './geo.mjs'
import React, { useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'

function App() {
  const [account, openAccount] = useState(false)
  const [state, set] = useState(null),
    [error, warn] = useState(''),
    [pending, setPending] = useState(''),
    [signup, mode] = useState(false)
  const [from, start] = useState(2),
    [to, end] = useState(4),
    [demo, simulate] = useState(true)
  const pages = React.useRef([])
  function logout() {
    pages.current = []
    sessionStorage.removeItem('dispatch')
    set(null)
  }
  async function api(path, data) {
    const token = sessionStorage.dispatch
    const res = await fetch(path, {
      signal: AbortSignal.timeout(50000),
      method: data ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).catch((error) => {
      throw Error(error.name === 'TimeoutError'
        ? 'Request timed out. Check your ride status before trying again.'
        : 'Cannot reach Dispatch. Check your connection and try again.')
    })
    const body = await res.json().catch(() => {
      throw Error('Dispatch is temporarily unavailable. Please try again.')
    })
    if (res.status === 401 && token === sessionStorage.dispatch) logout()
    if (!res.ok) throw Error(body.error || 'Request failed (' + res.status + ')')
    return body
  }
  const refreshing = React.useRef(null)
  async function refresh() {
    const token = sessionStorage.dispatch
    const page = pages.current
    if (!token || (refreshing.current?.token === token && refreshing.current.page === page)) return
    const request = { token, page }
    refreshing.current = request
    try {
      const s = await api('/api/state' + (page.length ? '?before=' + page.at(-1) : ''))
      if (token === sessionStorage.dispatch && page === pages.current) set(s)
    } catch (e) {
      if (token === sessionStorage.dispatch || !sessionStorage.dispatch) warn(e.message)
    } finally {
      if (refreshing.current === request) refreshing.current = null
    }
  }
  useEffect(() => {
    let socket
    if (!state) refresh()
    const timer = setInterval(() => {
      if (!socket?.connected && sessionStorage.dispatch) refresh()
    }, 3000)
    if (state && typeof window.io === 'function') {
      socket = window.io({ auth: { token: sessionStorage.dispatch } })
      let connected = false
      socket.on('connect', () => {
        if (connected) refresh()
        connected = true
      })
      socket.on('refresh', refresh)
    }
    const backup = setInterval(() => {
      if (socket?.connected) refresh()
    }, 30000)
    return () => {
      clearInterval(timer)
      clearInterval(backup)
      socket?.disconnect()
    }
  }, [state?.user.id])
  async function send(path, data) {
    const auth = path === '/guest' || path === '/auth'
    if (auth && pending) return
    if (auth) setPending(path)
    warn('')
    try {
      const result = await api(path, data)
      if (auth) {
        if (!result.token) throw Error('Could not sign you in. Please try again.')
        sessionStorage.dispatch = result.token
        openAccount(false)
        mode(false)
        if (result.state?.user) return set(result.state)
      }
      await refresh()
    } catch (e) {
      warn(e.message)
    } finally {
      if (auth) setPending('')
    }
  }
  const { places: p, user: u, rides = [], drivers = [] } = state || {}
  const r = rides.find((x) => !['Completed', 'Cancelled'].includes(x.status))
  const [offer, show] = useState(null),
    [revision, renew] = useState(0)
  const quote =
    offer?.uid === u?.id && offer?.from === from && offer?.to === to && offer?.demo === demo
      ? offer
      : null
  useEffect(() => {
    show(null)
    if (!u || u.role !== 'rider' || r || from === to) return
    let live = true,
      expiry
    const timer = setTimeout(async () => {
      try {
        const q = await api('/api/quote', { from, to, demo })
        if (live) {
          show(q)
          expiry = setTimeout(() => renew((n) => n + 1), 57000)
        }
      } catch (e) {
        if (live) {
          warn(e.message)
          expiry = setTimeout(() => renew((n) => n + 1), 5000)
        }
      }
    }, 120)
    return () => {
      live = false
      clearTimeout(timer)
      clearTimeout(expiry)
    }
  }, [u?.id, from, to, demo, r?.id, revision])
  const [method, setMethod] = useState('cash')
  const act = (action, extra = {}) =>
    send('/api/action', { action, from, to, demo, id: r?.id, method, quote: quote?.id, ...extra })
  const select = (label, val, change) => (
    <label>
      {label}
      <select value={val} onChange={(e) => change(+e.target.value)}>
        {stops.map(([name], i) => (
          <option key={i} value={i}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
  const a = p?.[r ? r.from : from],
    b = p?.[r ? r.to : to]
  const [target, choose] = useState('Pickup'),
    [gps, notify] = useState('')
  useEffect(() => {
    if (!r?.simulation) return
    const remaining = r.time + r.simulation.duration - state.now
    const timer = setTimeout(refresh, Math.max(100, remaining + 50))
    return () => clearTimeout(timer)
  }, [r?.id, r?.time, state?.now])
  const driver = u?.role === 'driver'
  const history = rides.filter((x) => x !== r)
  const total = state?.earnings ?? 0
  const due = !driver && state?.due
  function changePage(older) {
    pages.current = older ? [...pages.current, state.nextBefore] : pages.current.slice(0, -1)
    refresh()
  }
  const stops = p || [
    ['Boat Club', 23.245, 77.377, 18, 40],
    ['Van Vihar', 23.23, 77.365, 9, 64],
    ['New Market', 23.236, 77.402, 40, 55],
    ['MP Nagar', 23.232, 77.43, 67, 62],
    ['Rani Kamlapati', 23.222, 77.439, 74, 79],
    ['Bhopal Junction', 23.267, 77.413, 51, 15],
    ['DB City Mall', 23.233, 77.429, 62, 52],
    ['BHEL', 23.247, 77.468, 90, 36],
  ]
  const routeFields = (
    <div className="fields">
      {select('A · Pickup', from, start)}
      <button
        aria-label="Swap stops"
        onClick={() => {
          start(to)
          end(from)
        }}
      >
        ⇅
      </button>
      {select('B · Destination', to, end)}
    </div>
  )
  function pick(i) {
    if (driver || target === 'Pickup') {
      start(i)
      choose('Destination')
    } else {
      end(i)
      choose('Pickup')
    }
  }
  function locate() {
    if (!navigator.geolocation) return notify('GPS unavailable. Choose a stop manually.')
    notify('Locating you…')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const i = nearest(p, coords)
        if (i < 0) return notify('No stop within 5 km. Choose one manually.')
        start(i)
        choose('Destination')
        notify('Closest stop · ' + p[i][0])
      },
      () => notify('Location unavailable. Choose a stop manually.'),
      { timeout: 10000 },
    )
  }
  const gpsButton = (
    <>
      <button className="link" onClick={locate}>
        ◎ Find my nearest stop
      </button>
      <p aria-live="polite">{gps}</p>
    </>
  )
  return (
    <>
      <header>
        <strong>
          <i>↗</i> Dispatch
        </strong>
        <span className="location">
          <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>
          Bhopal, MP
        </span>
        <ThemeToggle />
        {!u && <button disabled={!!pending} onClick={() => {
          warn('')
          mode(false)
          openAccount(!account)
        }}>{account ? 'Plan a ride' : 'Sign in'}</button>}
        {u && (
          <button
            className="light"
            onClick={() => {
              logout()
              notify('')
              warn('')
            }}
          >
            Sign out · {u.name}
          </button>
        )}
      </header>
      <main>
        <section className="booking">
          {!u && !account && <img className="scene" src="/bhopal.svg" alt="" />}
          <small>{u ? (driver ? 'Driver dashboard' : 'Rider dashboard') : account ? 'Your account' : 'Bhopal city rides'}</small>
          {!u ? !account ? (
            <>
              <h1>Where to?</h1>
              <p>Choose your stops here or on the map.</p>
              {routeFields}
              <button className="primary" disabled={!!pending || from === to} onClick={() => send('/guest', {})}>
                {from === to ? 'Choose different stops' : pending ? 'Getting ready…' : <>Ride as a guest <span aria-hidden="true">→</span></>}
              </button>
              {error && <p role="alert">{error}</p>}
              <p className="hint">Simulated rides · No real charges</p>
            </>
          ) : (
            <>
              <h1>{signup ? 'Create account' : 'Welcome back'}</h1>
              <p>{signup ? 'Choose a rider or driver account.' : 'Sign in to ride or drive in Bhopal.'}</p>
              {error && <p role="alert">{error}</p>}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  send('/auth', { ...Object.fromEntries(new FormData(e.target)), signup })
                }}
              >
                <label htmlFor="username">Name or username</label>
                <input id="username"
                  placeholder="Enter your name"
                  aria-label="Full name or username"
                  autoComplete="username"
                  maxLength={48}
                  required
                  name="name"
                />
                <label htmlFor="password">Password</label>
                <input id="password" autoComplete={signup ? 'new-password' : 'current-password'}
                  placeholder="At least 8 characters"
                  aria-label="Password"
                  type="password"
                  required
                  name="password"
                />
                {signup && (
                  <select aria-label="Account type" name="role">
                    <option value="rider">Rider</option>
                    <option value="driver">Driver</option>
                  </select>
                )}
                <button disabled={!!pending} className="dark">
                  {pending === '/auth' ? (signup ? 'Creating account…' : 'Signing in…') : signup ? 'Register' : 'Sign in'}
                </button>
              </form>
              <button
                disabled={!!pending}
                className="link"
                onClick={() => {
                  warn('')
                  mode(!signup)
                }}
              >
                {signup ? 'Back to sign in' : 'Create an account'}
              </button>
            </>
          ) : r ? (
            <>
              <h1 aria-live="polite">{r.status === 'Riding' ? 'On the way' : r.status}</h1>
              <div className="steps">
                {['Searching', 'Offered', 'Accepted', 'Arrived', 'Riding'].map((s, i, list) => (
                  <div key={s} className={i <= list.indexOf(r.status) ? 'filled' : ''} />
                ))}
              </div>
              <div className="trip">
                <small>Pickup</small>
                <h2>{a[0]}</h2>
                <small>Destination</small>
                <h2>{b[0]}</h2>
              </div>
              <p>
                {driver
                  ? 'Rider · ' + r.riderName
                  : 'Driver · ' + (r.driverName || 'Waiting for availability')}
              </p>
              <h2>
                ₹{r.fare} · {methodName(r)}
              </h2>
              {!driver && r.simulation && ['Accepted', 'Arrived', 'Riding'].includes(r.status) &&
                <DriverChat key={r.id} ride={r} api={api} />}
              {driver ? (
                <>
                  <button onClick={() => act(r.status)}>
                    {
                      {
                        Offered: 'Accept ride',
                        Accepted: 'Confirm arrival',
                        Arrived: 'Start ride',
                        Riding:
                          r.pricing?.method === 'online' ? 'Finish ride' : 'Finish & confirm cash',
                      }[r.status]
                    }
                  </button>
                  {r.status === 'Offered' && (
                    <button className="light" onClick={() => act('reject')}>
                      Decline
                    </button>
                  )}
                </>
              ) : (
                (!r.demo || r.status !== 'Riding') && (
                  <button className="light" onClick={() => act('cancel')}>
                    Cancel ride
                  </button>
                )
              )}
            </>
          ) : driver ? (
            <>
              <h1>{u.online ? 'Online' : 'Offline'}</h1>
              <div className="trip">
                <small>Demo earnings</small>
                <h2>₹{total}</h2>Current stop · {p[u.at][0]}
              </div>
              {select('Choose your stop', from, start)}
              {gpsButton}
              <button onClick={() => act('location', { online: true })}>
                {u.online ? 'Update stop' : 'Go online'}
              </button>
              {u.online && (
                <button
                  className="light"
                  onClick={() => act('location', { online: false, from: u.at })}
                >
                  Go offline
                </button>
              )}
            </>
          ) : due ? (
            <Checkout key={due.id} ride={due} p={p} send={send} />
          ) : (
            <>
              <h1>Plan your ride</h1>
              {routeFields}
              {gpsButton}
              <label className="check">
                <input
                  type="checkbox"
                  checked={demo}
                  onChange={(e) => simulate(e.target.checked)}
                />{' '}
                Simulated driver
              </label>
              <label>
                Payment method
                <select value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="cash">Cash · simulated</option>
                  <option value="online">Online · simulated</option>
                </select>
              </label>
              <p>Demo trip · No real charges</p>
              {!quote && from !== to && (
                <p role="status">
                  Estimated ₹{45 + Math.round(km(p[from], p[to]) * 16)} · Direct distance before demand pricing.
                  Checking road distance…
                </p>
              )}
              {quote && (
                <div className="receipt" aria-live="polite">
                  <div>
                    <b>
                      {quote.road.km.toFixed(2)} km {quote.road.points ? 'by road' : 'direct'}
                    </b>
                    <b>{method === 'cash' ? 'Cash' : 'Online'} demo</b>
                  </div>
                  <div>
                    Base fare<span>₹{quote.base}</span>
                  </div>
                  <div>
                    Distance · ₹16/km<span>₹{quote.distanceFee}</span>
                  </div>
                  <div>
                    {quote.extra ? 'High demand' : 'Standard demand'} · {quote.multiplier}×
                    <span>+₹{quote.extra}</span>
                  </div>
                  {!quote.road.points && (
                    <p>Road routing unavailable. This fare uses direct distance.</p>
                  )}
                </div>
              )}
              <button disabled={!quote} onClick={() => act('book')}>
                {from === to
                  ? 'Choose different stops'
                  : quote
                    ? 'Book for ₹' + quote.fare + '　→'
                    : 'Checking final fare…'}
              </button>
              <p>Quotes refresh every minute. Your fare is fixed once booked.</p>
            </>
          )}
          {u && error && <p role="alert">{error}</p>}
        </section>
        <div className="board">
          {!r && !due && (
            <nav>
              {driver ? 'Tap your stop' : 'Choose on map'}
              {!driver &&
                ['Pickup', 'Destination'].map((v) => (
                  <button key={v} aria-pressed={target === v} onClick={() => choose(v)}>
                    {v}
                  </button>
                ))}
            </nav>
          )}
          <City
            awaitingQuote={!!u && !driver && !r && !due && !quote}
            quoted={due?.pricing?.road || r?.pricing?.road || quote?.road}
            p={stops}
            from={due?.from ?? r?.from ?? from}
            to={due?.to ?? r?.to ?? (driver ? null : to)}
            onPick={r || due ? null : pick}
            ride={r}
            drivers={drivers}
            now={state?.now}
          />
        </div>
      </main>
      {u && <History rides={history} p={p}>
        {pages.current.length > 0 && <button className="link" onClick={() => changePage(false)}>Newer rides</button>}
        {state.nextBefore && <button className="link" onClick={() => changePage(true)}>Older rides</button>}
      </History>}
      <footer className="site-foot">Dispatch · Ride simulator <a href="/docs" target="_blank" rel="noopener">API docs ↗</a></footer>
    </>
  )
}
createRoot(document.getElementById('root')).render(
  location.pathname === '/admin' ? <Admin /> : <App />,
)

