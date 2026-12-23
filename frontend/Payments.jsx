import React, { useState } from 'react'

export const methodName = (r) => (r.pricing?.method === 'online' ? 'Online demo' : 'Cash demo')

function receipt(r, p) {
  const payment = r.payments?.find((x) => x.outcome === 'Paid')
  const q = r.pricing
  const lines = [
    'DISPATCH | SIMULATED RECEIPT',
    'Demo only. No money transferred.',
    'Ride #' + r.id,
    'Reference: ' + (payment?.ref || 'Legacy demo ride ' + r.id),
    'Date: ' + new Date(payment?.time || r.time).toISOString(),
    'Pickup: ' + p[r.from][0],
    'Destination: ' + p[r.to][0],
    'Method: ' + methodName(r),
    ...(q
      ? [
          'Base: INR ' + q.base,
          'Distance charge: INR ' + q.distanceFee,
          'Demand surcharge: INR ' + q.extra,
        ]
      : []),
    'Total: INR ' + r.fare,
  ]
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }),
  )
  link.download = 'Dispatch-demo-' + r.id + '.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}

export function Checkout({ ride, p, send }) {
  const [busy, setBusy] = useState(false)
  const failed = ride.payments?.length > 0
  async function pay(outcome) {
    setBusy(true)
    try {
      await send('/api/payment', { id: ride.id, outcome })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="trip">
      <small>Simulated checkout · #{ride.id}</small>
      <h1>₹{ride.fare}</h1>
      <b>
        {p[ride.from][0]} → {p[ride.to][0]}
      </b>
      <p>No money will move. Choose an outcome to test checkout.</p>
      {failed && <p role="alert">Demo payment failed. You can try again.</p>}
      <button disabled={busy} onClick={() => pay('Paid')}>
        {failed ? 'Retry' : 'Simulate payment'} · ₹{ride.fare}
      </button>
      <button disabled={busy} className="light" onClick={() => pay('Failed')}>
        Simulate failure
      </button>
    </div>
  )
}
export function History({ rides, p, children }) {
  return (
    <aside>
      <h2>Rides and payments</h2>
      {!rides.length && <p>Completed and cancelled trips will appear here.</p>}
      {rides.map((x) => (
        <div key={x.id}>
          <span>
            #{x.id} · {p[x.from][0]} → {p[x.to][0]}
            <p>
              {new Date(x.created).toLocaleString('en-IN')} · {x.status}
            </p>
            {x.payments?.map((a) => (
              <p key={a.ref}>
                {a.outcome} · {new Date(a.time).toLocaleTimeString('en-IN')} · {a.ref.slice(0, 12)}
              </p>
            ))}
          </span>
          <span>
            {x.status === 'Cancelled' ? (
              'No charge'
            ) : (
              <>
                <b>
                  ₹{x.fare} · {methodName(x)}
                </b>
                {x.paid ? (
                  <button className="link" onClick={() => receipt(x, p)}>
                    Download demo receipt ↓
                  </button>
                ) : (
                  <p>Payment pending</p>
                )}
              </>
            )}
          </span>
        </div>
      ))}
      {children}
    </aside>
  )
}
