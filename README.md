# Dispatch

## Real-time driver matching and ride booking in Bhopal

> Book a ride, follow a simulated car through Bhopal and test checkout. Open a second tab as a driver to experience the same trip from the other side.

<div align="center">

![Node.js](https://img.shields.io/badge/Node.js-22.17+-33834a?style=flat-square&logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-20252b?style=flat-square&logo=express)
![React](https://img.shields.io/badge/React-18-172a38?style=flat-square&logo=react)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Neon-336791?style=flat-square&logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-6-283b4d?style=flat-square&logo=prisma)
![Redis](https://img.shields.io/badge/Redis-7.4-bc3027?style=flat-square&logo=redis&logoColor=white)
![Kafka](https://img.shields.io/badge/Kafka-3.9.1-232323?style=flat-square&logo=apachekafka)
![Docker](https://img.shields.io/badge/Docker-Compose-126acf?style=flat-square&logo=docker&logoColor=white)

[Preview](#application-preview) · [Architecture](#architecture) · [Setup](#getting-started) · [API](#api-reference) · [Matching](#driver-matching-and-locking)

</div>

---

## What is Dispatch?

Dispatch is a local ride-hailing simulator with eight Bhopal stops. A rider chooses a route, gets a time-limited fare and can follow the trip through pickup, travel and payment. A driver can set availability, accept or decline offers and review earnings.

Two modes demonstrate the same workflow. The standalone app uses SQLite and local matching. The full stack uses PostgreSQL, Kafka search events, Redis geospatial queries and Socket.IO updates. Both modes use simulated payments.

## Application preview

<!-- gallery -->
Screens captured from the local preview with sample data. The map shows the offline city diagram.

### Home page

![Home page in light mode](docs/screenshots/Home.png)

### Book a ride

![Book a ride in dark mode](docs/screenshots/Book.png)

### Track a ride

![Track a ride in light mode](docs/screenshots/Track.png)

### Simulated checkout

![Simulated checkout in dark mode](docs/screenshots/Payment.png)

### Driver dashboard

![Driver dashboard in light mode](docs/screenshots/Driver.png)

### Operations dashboard

![Operations dashboard in dark mode](docs/screenshots/Admin.png)

<!-- /gallery -->

**[Open the six-screen preview](docs/preview.html)** — Download the HTML file or open it locally in a browser. Choose a screen and use **Toggle theme** to compare the light and dark layouts. The preview contains static sample data. It runs without a server or account.

| Screen | What to try in the app |
| --- | --- |
| Home | Start as a guest or register as a rider or driver. |
| Book | Choose New Market and Rani Kamlapati. Compare the route, demand multiplier and total. |
| Track | Watch the simulated driver reach the pickup and travel to the destination. |
| Payment | Simulate a failure, retry and download a demo receipt. |
| Driver | Change stops, go online and accept a manual ride. |
| Admin | Review paid fares, online drivers and the last seven days of bookings. |

### Dark mode

The app follows your device theme on first visit. Use **Dark** or **Light** in the header to override it. The choice stays in the browser for that origin, including the admin dashboard. The offline city diagram and street map both adapt to your selection.

---

## Architecture

![Dispatch architecture showing the React client, Express gateway, six service processes, shared database, Kafka and Redis](docs/architecture.svg)

The gateway handles browser traffic. The ride service stores the booking, and the matching service uses Kafka and Redis to find and reserve a driver. The notification service manages subscriptions for live updates.

### Services and pages

The gateway supervises six Node.js child processes. They communicate through local IPC and share a transactional database. Only the gateway exposes the application port. The workers start together on one machine.

| Directory in backend | Responsibility |
| --- | --- |
| api-gateway | HTTP routing, session verification, Socket.IO connections and worker supervision |
| auth-service | Guest access, registration, bcrypt password hashing and JWT issuance |
| ride-service | Quotes, bookings, trip transitions, simulations and dashboard totals |
| location-service | Driver stop and online status |
| matching-service | Kafka publishing and consumption, Redis searches and assignment in full-stack mode |
| payment-service | Online simulation, retries and payment references |
| notification-service | Socket authentication, subscriptions and refresh recipients |
| shared | Database access, common business rules and IPC helpers |

## Tech stack

| Layer | Tools |
| --- | --- |
| Interface | React 18, CSS, esbuild |
| Navigation | Leaflet, OpenStreetMap, OSRM, browser geolocation |
| Backend | Node.js, Express, JWT, bcryptjs |
| Storage | SQLite or Neon PostgreSQL through Prisma Client and parameterized SQL |
| Events | Apache Kafka, KafkaJS, Redis GEO, Socket.IO |
| Development | Docker Compose, OpenAPI 3, Swagger UI, Node test runner |

---

## Getting started

### 1. Install dependencies

Use Node.js 22.17 or newer with npm. Open a terminal in the project root next to package.json.

```powershell
npm.cmd install
npm.cmd test
```

On macOS or Linux use npm in place of npm.cmd. Run the commands below for a credential-free local demo.

```powershell
npm.cmd start
```

Open [localhost on port 4141](http://127.0.0.1:4141). Use the alternate URL in the terminal if that port is occupied.

### 2. Choose a Windows launcher

| Launcher | Database | Infrastructure |
| --- | --- | --- |
| [Start-Dispatch.cmd](Start-Dispatch.cmd) | Local SQLite | Local scoring and polling |
| [Start-Neon.cmd](Start-Neon.cmd) | Neon PostgreSQL | Local scoring and polling |
| [Start-Stack.cmd](Start-Stack.cmd) | Neon PostgreSQL | Docker Redis and Kafka, Socket.IO |

Run one launcher at a time against a given database. Stop the old server with Ctrl+C. The Windows launchers check for missing packages and rebuild the frontend.

### 3. Start the full stack

1. Start Docker Desktop and run Start-Stack.cmd. Compose starts Redis and Kafka on loopback ports 16379 and 19092.
2. The launcher tests matching and notifications against temporary SQLite before requesting a database URL.
3. Enter your own SSL-enabled Neon URL in the hidden prompt. Use a dedicated database. The app applies [schema.sql](schema.sql) and seeds four simulated drivers on first use.
4. Open [Dispatch on port 4142](http://127.0.0.1:4142) or the printed URL. Check [/health](http://127.0.0.1:4142/health) for six responsive workers.

Switching databases keeps their records separate. Avoid Prisma db push because schema.sql defines partial indexes and constraints. Stop the Docker services after the demo with the command below.

```powershell
docker compose stop
```

## Testing the flow

**Solo ride.** Choose Ride as a guest, select two distinct stops and keep Simulated driver enabled. Select online payment and book. After assignment, the demo takes about 36 seconds. Try a failed payment followed by a successful retry. Look for the receipt in ride history.

**Two-person demo.** In one tab register a driver, select a stop and go online. In a separate tab register a rider or use guest mode. Turn off Simulated driver and book. In the driver tab accept the offer, confirm arrival, start the ride and finish. A rejected or expired offer skips that driver for that booking.

**Operations.** Open the private dashboard link printed at startup. The temporary operator token is in the URL fragment. Keep the link private. The dashboard removes the fragment and retains the token in the current tab. Exit dashboard clears the token. Restarting the gateway invalidates existing sessions and dashboard links.

Paid fares include completed, settled demo rides. Online totals include simulated drivers. The chart counts booking requests by day in India time, including cancellations. The dashboard refreshes every five seconds.

---

## API reference

Open **/docs** on the running server for Swagger UI, or **/openapi.json** for the OpenAPI specification. Requests in Swagger affect the running database. For a sandbox session, start SQLite, execute POST /guest and use the returned token in Authorize. Database URLs never belong in Swagger.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | /health | Worker process IDs, availability and configured database mode |
| POST | /guest | Issue a guest token |
| POST | /auth | Register or sign in |
| GET | /api/state | Get authorized rides, stops and available drivers |
| POST | /api/quote | Price a route for 60 seconds |
| POST | /api/action | Change availability, book, cancel, reject or advance a ride |
| POST | /api/payment | Simulate checkout for a completed online ride |
| GET | /admin/summary | Operator-only aggregate statistics |

### Quote and book

Send the first body to POST /api/quote with your rider bearer token.

```json
{ "from": 2, "to": 4, "demo": true }
```

Copy the returned id into the booking body for POST /api/action. The same rider, stops and demo setting must be used.

```json
{
  "action": "book",
  "from": 2,
  "to": 4,
  "demo": true,
  "method": "online",
  "quote": "REPLACE_WITH_QUOTE_ID"
}
```

## Driver matching and locking

In standalone mode the ride worker scores available drivers by approximate distance minus a rating adjustment. In full-stack mode the matching worker uses the following sequence.

```mermaid
sequenceDiagram
  participant DB as Database
  participant M as Matching worker
  participant K as Kafka
  participant R as Redis
  M->>DB: Read searching rides
  M->>K: Publish ride ID
  K-->>M: Deliver search event
  M->>DB: Check current ride and drivers
  M->>R: Search within 15 km
  R-->>M: Return nearest candidates
  M->>R: Acquire driver lease
  M->>DB: Recheck availability and save offer
  M->>R: Release owned lease
```

Each Redis lease expires after 15 seconds. A token check prevents one worker from releasing another worker’s lease. Partial unique indexes enforce at most one active ride per driver and rider. Duplicate events are checked against the current ride state. Successful simulated payments also have a unique index per ride.

### Kafka topics

| Topic | Consumer group | Purpose |
| --- | --- | --- |
| dispatch.search.neon | matching-neon | PostgreSQL ride searches |
| dispatch.search.smoke | matching-smoke | Isolated launcher test |
| dispatch.search.local | matching-local | Kafka with local storage when explicitly enabled |

Messages carry ride IDs. Searching rides are republished about every five seconds. Socket.IO sends refresh signals and clients fetch authorized state through the gateway.

## Ride status lifecycle

```mermaid
stateDiagram-v2
  [*] --> Searching
  Searching --> Offered : Driver found
  Offered --> Searching : Declined or expired
  Offered --> Accepted
  Accepted --> Arrived
  Arrived --> Riding
  Riding --> Completed
  Searching --> Cancelled
  Offered --> Cancelled
  Accepted --> Cancelled
  Arrived --> Cancelled
  Completed --> [*]
  Cancelled --> [*]
```

## Fares, maps and payment simulation

The base fare is ₹45 plus ₹16 per road kilometre, rounded to rupees. Demand is calculated separately for simulated and manual trips. Divide the active trips plus the new request by online drivers, using at least one as the denominator.

| Demand | Multiplier |
| --- | --- |
| Up to 75% | 1× |
| Above 75% through 100% | 1.25× |
| Above 100% | 1.5× |

A 5.1 km ride at standard demand costs ₹127. The booked fare stays fixed. If routing fails, Dispatch labels the direct-distance estimate. The optional GPS button uses one browser location fix to suggest a stop within 5 km. Raw GPS coordinates stay in the browser. Map tiles come from OpenStreetMap, and selected stop coordinates go to the public OSRM demo router.

Cash settlement occurs when the ride finishes. Online checkout supports simulated success, failure and retry. No card details, payment accounts or real transfers are involved.

## Troubleshooting and limits

- **A worker stopped.** The gateway retries up to four restarts in one minute. Check the ride before retrying a write. Health checks report process responsiveness, not third-party availability.
- **A quote expired.** Wait for the next quote after a route change or a ride worker restart.
- **The street map is missing.** Use the offline diagram. Route previews and street tiles require connectivity.
- **Testing locally.** The test suite uses an isolated temporary SQLite database. It deliberately stops a payment worker to verify recovery and duplicate payment protection.
- **Deployment scope.** This local simulator loads shared data for each transaction and serializes writes. It does not provide continuous GPS tracking, independent service deployment or live payments.

---



