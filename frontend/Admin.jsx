import ThemeToggle from './ThemeToggle.jsx'
import React, { useEffect, useState } from 'react'
const money = (value) => '₹' + value.toLocaleString('en-IN')
export default function Admin() {
  const [data, set] = useState(null),
    [error, warn] = useState('')
  useEffect(() => {
    if (location.hash.length > 1) {
      sessionStorage.operator = location.hash.slice(1)
      history.replaceState(null, '', '/admin')
    }
    let live = true,
      timer
    async function refresh() {
      try {
        const res = await fetch('/admin/summary', {
          headers: { Authorization: 'Bearer ' + sessionStorage.operator },
        })
        if (!live) return
        if (res.status === 403) {
          set(null)
          warn('Open the private dashboard link in your Dispatch terminal.')
          return
        }
        if (!res.ok) throw Error()
        set(await res.json())
        warn('')
      } catch {
        if (live) warn('Updates paused. Retrying in five seconds.')
      }
      if (live) timer = setTimeout(refresh, 5000)
    }
    refresh()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [])
  const max = Math.max(1, ...(data?.days || []).map((d) => d.count))
  return (
    <div className="ops">
      <header>
        <strong>
          <i>↗</i> Dispatch
        </strong>
        <span>OPERATIONS</span>
        <ThemeToggle />
        <button
          className="light"
          onClick={() => {
            sessionStorage.removeItem('operator')
            location.assign('/')
          }}
        >
          Exit dashboard
        </button>
      </header>
      <small>BHOPAL / SIMULATION</small>
      <h1>Operations overview</h1>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p>Loading operations…</p>}
      {data && (
        <>
          <p>
            Updated {new Date(data.updated).toLocaleTimeString('en-IN')} · All trips, including
            simulations
          </p>
          <div className="metrics">
            {[
              ['Paid fares', money(data.revenue), data.unpaid + ' pending payments'],
              ['Active rides', data.active, data.waiting + ' awaiting a match'],
              [
                'Online drivers',
                data.online + ' / ' + data.drivers,
                data.bots + ' simulated online',
              ],
              [
                'Completed',
                data.completed,
                data.cancelled + ' cancelled · ' + data.trips + ' total',
              ],
            ].map(([title, n, detail]) => (
              <section key={title}>
                <small>{title}</small>
                <h2>{n}</h2>
                <p>{detail}</p>
              </section>
            ))}
          </div>
          <div className="charts">
            <section>
              <h2>Bookings · Last 7 days</h2>
              <p>Daily requests, including cancellations · IST</p>
              <div className="bars">
                {data.days.map((d) => (
                  <div key={d.date}>
                    <b>{d.count}</b>
                    <div style={{ height: Math.max(2, (d.count / max) * 132) }} />
                    <span>
                      {d.date.slice(8)}/{d.date.slice(5, 7)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
            <section>
              <h2>Top pickup stops</h2>
              <p>All-time bookings</p>
              {data.pickups
                .filter((x) => x.count)
                .map((x) => (
                  <div className="stop" key={x.name}>
                    <b>{x.name}</b>
                    <span>{x.count}</span>
                  </div>
                ))}
              {!data.trips && <p>No rides yet.</p>}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

