import React, { useState, useRef, useEffect } from 'react'
import { position, along } from './geo.mjs'
let loading
function load() {
  if (!loading)
    loading = new Promise((resolve, reject) => {
      const css = document.createElement('link')
      css.rel = 'stylesheet'
      css.href = '/leaflet.css'
      document.head.append(css)
      const script = document.createElement('script')
      script.src = '/leaflet.js'
      script.onload = () => resolve(window.L)
      script.onerror = reject
      document.head.append(script)
    })
  return loading
}
export default function City({ awaitingQuote, quoted, p, from, to, onPick, ride, drivers, now }) {
  const [online, toggle] = useState(HAS_MAP),
    [message, note] = useState('')
  const [route, setRoute] = useState(null)
  const host = useRef(),
    handler = useRef(),
    car = useRef()
  handler.current = onPick
  const a = p[from],
    b = p[to],
    vehicle = position(ride, p, now)
  const point = (v) => [v[1], v[2]]
  const key = from + '-' + to
  const road = quoted ? (quoted.points ? quoted : null) : route?.key === key ? route : null
  useEffect(() => {
    if (!online || !b || from === to || quoted || awaitingQuote) return
    const abort = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const result = await fetch(
          'https://router.project-osrm.org/route/v1/driving/' +
            a[2] +
            ',' +
            a[1] +
            ';' +
            b[2] +
            ',' +
            b[1] +
            '?overview=full&geometries=geojson',
          { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(2500)]) },
        )
        const path = (await result.json()).routes[0]
        if (!abort.signal.aborted)
          setRoute({
            key,
            km: (path.distance / 1000).toFixed(1),
            min: Math.ceil(path.duration / 60),
            points: path.geometry.coordinates.map(([x, y]) => [y, x]),
          })
      } catch {}
    }, 1100)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [online, key, !!quoted, awaitingQuote])
  const [approach, setApproach] = useState(null)
  useEffect(() => {
    if (!online || !ride?.demo || ride.origin == null || ride.origin === from) return
    const v = p[ride.origin],
      abort = new AbortController()
    fetch(
      'https://router.project-osrm.org/route/v1/driving/' +
        v[2] +
        ',' +
        v[1] +
        ';' +
        a[2] +
        ',' +
        a[1] +
        '?overview=full&geometries=geojson',
      { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(2500)]) },
    )
      .then((res) => res.json())
      .then((json) =>
        setApproach({
          id: ride.id,
          points: json.routes[0].geometry.coordinates.map(([x, y]) => [y, x]),
        }),
      )
      .catch(() => {})
    return () => abort.abort()
  }, [online, ride?.id, ride?.origin, from])
  const stops = drivers.map((d) => d.at).join(',')
  const current = useRef()
  current.current = vehicle
  useEffect(() => {
    if (!online) return
    let disposed = false,
      map,
      errors = 0
    function fallback() {
      if (!disposed) {
        note('Map unavailable')
        toggle(false)
      }
    }
    load()
      .then((L) => {
        if (disposed) return
        map = L.map(host.current, { scrollWheelZoom: false, zoomControl: false })
        L.control.zoom({ position: 'bottomright' }).addTo(map)
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        })
          .on('tileerror', () => {
            if (++errors > 5) fallback()
          })
          .addTo(map)
        map.fitBounds(p.map(point), { padding: [35, 45], maxZoom: 14 })
        if (b)
          L.polyline(road?.points || [point(a), point(b)], {
            color: '#106b63',
            weight: 5,
            dashArray: road ? null : '7 10',
          }).addTo(map)
        p.forEach((v, i) => {
          const label = (i === from ? 'A · ' : i === to ? 'B · ' : '') + v[0]
          L.circleMarker(point(v), {
            radius: 10,
            color: 'white',
            weight: 3,
            fillOpacity: 1,
            fillColor:
              i === from
                ? '#172b40'
                : i === to
                  ? '#106b63'
                  : drivers.some((d) => d.at === i)
                    ? '#dd8700'
                    : '#263649',
          })
            .bindTooltip(label, { permanent: i === from || i === to, direction: 'top' })
            .on('click', () => handler.current?.(i))
            .addTo(map)
        })
        car.current = L.circleMarker(point(current.current || a), {
          color: '#152f37',
          fillColor: '#ffd24a',
          fillOpacity: 1,
          radius: 12,
          opacity: current.current ? 1 : 0,
        }).addTo(map)
        if (!current.current) car.current.setStyle({ fillOpacity: 0 })
      })
      .catch(fallback)
    return () => {
      disposed = true
      map?.remove()
      car.current = null
    }
  }, [online, key, road?.points?.length, stops])
  useEffect(() => {
    car.current?.setStyle({ opacity: vehicle ? 1 : 0, fillOpacity: vehicle ? 1 : 0 })
    if (!vehicle || !online) return
    const riding = ride.status === 'Riding'
    const path = riding
      ? road?.points
      : ride.status === 'Accepted' && approach?.id === ride.id
        ? approach.points
        : null
    if (!path) {
      car.current?.setLatLng(point(vehicle))
      return
    }
    const start = performance.now()
    let frame
    function animate() {
      const t = (now - ride.time + performance.now() - start) / (riding ? 18000 : 6000)
      car.current?.setLatLng(along(path, t))
      if (t < 1) frame = requestAnimationFrame(animate)
    }
    animate()
    return () => cancelAnimationFrame(frame)
  }, [now, !!vehicle, online, approach, road?.points?.length])
  const x = (v) => v[3] * 6,
    y = (v) => v[4] * 4.8
  return (
    <article>
      <div className="mapbar">
        <b>Bhopal</b>
        {HAS_MAP && (
          <button
            onClick={() => {
              note('')
              toggle(!online)
            }}
          >
            {online ? 'City diagram' : 'Street map'}
          </button>
        )}
      </div>
      {online ? (
        <div className="map" ref={host} />
      ) : (
        <svg viewBox="0 0 600 480" aria-label="Bhopal stop diagram">
          <defs>
            <pattern
              id="blocks"
              width="55"
              height="34"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-27)"
            >
              <rect width="55" height="34" fill="#e9e9df" stroke="#fff" strokeWidth="4" />
            </pattern>
          </defs>
          <rect width="600" height="480" fill="url(#blocks)" />
          <path fill="#a7dce9" d="M0 0H235Q220 105 135 139T0 270Z" />
          <text x="44" y="91">
            Upper Lake
          </text>
          <path
            d="M0 370L240 264L310 72L600 20M190 480L436 372L540 172L600 162M0 300L109 193L240 264L400 295L540 172"
            stroke="white"
            strokeWidth="14"
            fill="none"
          />
          {b && (
            <line
              x1={x(a)}
              y1={y(a)}
              x2={x(b)}
              y2={y(b)}
              stroke="#106b63"
              strokeWidth="5"
              strokeDasharray="8 6"
            />
          )}
          {p.map((v, i) => (
            <g
              key={i}
              role="button"
              tabIndex={onPick ? 0 : -1}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onPick?.(i)
              }}
              onClick={() => onPick?.(i)}
              transform={'translate(' + x(v) + ' ' + y(v) + ')'}
            >
              <circle
                r="11"
                stroke="white"
                strokeWidth="3"
                fill={
                  i === from
                    ? '#172b40'
                    : i === to
                      ? '#106b63'
                      : drivers.some((d) => d.at === i)
                        ? '#dd8700'
                        : '#263649'
                }
              />
              <text y={i === 3 ? 27 : -18} textAnchor="middle">
                {v[0]}
              </text>
            </g>
          ))}
          {vehicle && (
            <circle
              cx={x(vehicle)}
              cy={y(vehicle)}
              r="11"
              stroke="#142636"
              strokeWidth="4"
              fill="#ffd24a"
            />
          )}
        </svg>
      )}
      <footer>
        {online && road
          ? Number(road.km).toFixed(2) + ' km by road · ~' + road.min + ' min · OSRM'
          : online
            ? 'Direct line · OpenStreetMap'
            : (message ? message + ' · ' : '') + 'Offline diagram'}
        {ride?.demo ? ' · Simulated car' : ''}
      </footer>
    </article>
  )
}
