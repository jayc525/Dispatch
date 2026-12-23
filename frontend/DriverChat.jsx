import React, { useEffect, useRef, useState } from 'react'

export default function DriverChat({ ride, api }) {
  const [lines, setLines] = useState([])
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState('')
  const log = useRef()
  const add = (text, mine = false) => setLines(old => [...old, { text, mine }])

  useEffect(() => {
    const status = ride.status
    const text = status === 'Arrived' ? "I'm at the gate!" :
      status === 'Accepted' ? ride.simulation.hello : 'Heading to your destination now.'
    const timer = setTimeout(() => add(text), 550)
    return () => clearTimeout(timer)
  }, [ride.status])
  useEffect(() => {
    log.current.scrollTop = log.current.scrollHeight
  }, [lines, busy])

  async function send(event) {
    event.preventDefault()
    const message = draft.trim()
    if (!message || busy) return
    setDraft('')
    add(message, true)
    setBusy(true)
    try {
      const [answer] = await Promise.all([
        api('/api/chat', { id: ride.id, message }),
        new Promise(resolve => setTimeout(resolve, 800 + Math.random() * 600)),
      ])
      add(answer.reply)
    } catch (error) {
      add('Message failed. ' + error.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="driver-chat" aria-label="Simulated driver chat">
      <b>{ride.driverName} · {ride.simulation.personality}</b>
      <small>Simulated chat · Replies may use AI</small>
      <div className="chat-log" ref={log} role="log">
        {lines.map((line, i) => <span key={i} className={line.mine ? 'mine' : ''}>{line.text}</span>)}
        {busy && <em>{ride.driverName} is typing…</em>}
      </div>
      <form onSubmit={send}>
        <input aria-label="Message driver" placeholder="Message driver" maxLength={240}
          value={draft} onChange={e => setDraft(e.target.value)} />
        <button disabled={busy || !draft.trim()}>Send</button>
      </form>
    </section>
  )
}
