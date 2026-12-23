import React, { useState, useRef, useEffect } from 'react'
import { position, along, progress, km } from './geo.mjs'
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
  const marker = useRef()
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
          origin: ride.origin, id: ride.id,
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
            color: '#b54a2c',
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
                ? '#202f4a'
                : i === to
                  ? '#b54a2c'
                  : drivers.some((d) => d.at === i)
                    ? '#ce842e'
                    : '#536783',
          })
            .bindTooltip(label, { permanent: i === from || i === to, direction: 'top' })
            .on('click', () => handler.current?.(i))
            .addTo(map)
        })
        car.current = L.circleMarker(point(current.current || a), {
          color: '#192437',
          fillColor: '#ffa375',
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
    if (!vehicle) return
    const riding = ride.status === 'Riding'
    const path = riding
      ? road?.points
      : ride.status === 'Accepted' && approach?.id === ride.id && approach.origin === ride.origin
        ? approach.points
        : null
    const start = performance.now()
    let frame
    function animate() {
      const clock = now + performance.now() - start
      const t = progress(ride, clock)
      if (online && path) car.current?.setLatLng(along(path, t))
      else {
        const v = position(ride, p, clock)
        car.current?.setLatLng(point(v))
        marker.current?.setAttribute('cx', v[3] * 6)
        marker.current?.setAttribute('cy', v[4] * 4.8)
      }
      if (t < 1 && ride.status !== 'Offered') frame = requestAnimationFrame(animate)
    }
    animate()
    return () => cancelAnimationFrame(frame)
  }, [now, !!vehicle, online, approach, road?.points?.length])
  const x = (v) => v[3] * 6,
    y = (v) => v[4] * 4.8
  return (
    <article>
      <div className="mapbar">
        <b>{ride ? "Trip map" : "Route preview"}</b>
        {HAS_MAP && (
          <button
            onClick={() => {
              note('')
              toggle(!online)
            }}
          >
            {online ? 'City view' : 'Street map'}
          </button>
        )}
      </div>
      {online ? (
        <div className="map" ref={host} />
      ) : (
        <div className="diagram"><svg viewBox="0 16 600 438" aria-label="Bhopal stop diagram">
          <defs>
            <pattern
              id="blocks"
              width="55"
              height="34"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-27)"
            >
              <rect width="55" height="34" fill="var(--land)" stroke="var(--street)" strokeWidth="4" />
            </pattern>
          </defs>
          <rect x="-500" y="-500" width="1600" height="1480" fill="url(#blocks)" />
          <path fill="var(--park)" d="M-200 200 72 168 120 244 25 337-200 362ZM345 5 492-80 573 43 416 88ZM126 408 182 366 252 415 214 555 72 516ZM490 327 650 238 718 399 524 422Z"/>
          <path d="M-190 427Q163 419 257 307T417 140L800 35M168-100Q158 101 350 205T750 550M-200 360Q180 252 206 139T241-100M320 625L366 319Q420 216 782 227" stroke="var(--street)" strokeWidth="7" fill="none"/>
          <path fill="var(--lake)" d="M-500-500H365L235 0Q220 105 135 139T-100 260H-500Z" />
          <path d="M-120 50H33m10 0h46m32 19h37M22 117h60m-90 20h24" stroke="#fff" opacity=".55" strokeWidth="2" />
          <text className="lake" x="44" y="91">
            Upper Lake
          </text>
          <path
            d="M-200 450L240 264L310 72L900-30M-9 565L436 372L540 172L900 112M-54 357L109 193L240 264L400 295L540 172"
            stroke="var(--street)"
            strokeWidth="12"
            fill="none"
          />
          {b && (
            <line
              x1={x(a)}
              y1={y(a)}
              x2={x(b)}
              y2={y(b)}
              stroke="var(--brand)"
              strokeWidth="5"
              strokeDasharray="9 7" strokeLinecap="round"
            />
          )}
          {p.map((v, i) => (
            <g
              key={i}
              role="button"
              tabIndex={onPick ? 0 : -1}
              onKeyDown={(e) => {
                if (onPick && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onPick(i) }
              }}
              onClick={() => onPick?.(i)}
              transform={'translate(' + x(v) + ' ' + y(v) + ')'}
            >
              <circle r="23" fill="transparent" />
              {(i === from || i === to) && <circle r="21" opacity=".17" fill="var(--brand)" />}
              <circle
                r={i === from || i === to ? 14 : 8}
                stroke="white"
                strokeWidth="3"
                fill={
                  i === from
                    ? '#202f4a'
                    : i === to
                      ? '#b54a2c'
                      : drivers.some((d) => d.at === i)
                        ? '#ce842e'
                        : '#536783'
                }
              />
              {(i === from || i === to) && <text className="pin" y="4" textAnchor="middle">{i === from ? 'A' : 'B'}</text>}
              <text y={i === 3 ? 24 : -22} x={i === 3 ? 39 : 0} textAnchor="middle">
                {v[0]}
              </text>
            </g>
          ))}
          {vehicle && (
            <circle
              ref={marker}
              cx={x(vehicle)}
              cy={y(vehicle)}
              r="11"
              stroke="#192437"
              strokeWidth="4"
              fill="#ffa375"
            />
          )}
        </svg></div>
      )}
      <footer>
        <span>{!b ? a[0] : from === to ? 'Select a different destination' : online && road
          ? Number(road.km).toFixed(1) + ' km by road · ~' + road.min + ' min'
          : km(a, b).toFixed(1) + ' km direct'}</span>
        <span>{ride?.demo ? 'Simulated car' : online ? 'Bhopal, MP' : 'City diagram'}</span>
      </footer>
    </article>
  )
}
