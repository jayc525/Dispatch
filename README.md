[![Dispatch CI](https://github.com/jayc525/Dispatch/actions/workflows/ci.yml/badge.svg)](https://github.com/jayc525/Dispatch/actions/workflows/ci.yml)
# Dispatch

## Ride booking and driver matching in Bhopal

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
[![Vercel](https://img.shields.io/badge/Vercel-Live-000000?style=flat-square&logo=vercel&logoColor=white)](https://dispatch-five-dun.vercel.app)

[Live App](https://dispatch-five-dun.vercel.app) · [Preview](#application-preview) · [Architecture](#architecture) · [Setup](#getting-started) · [API](#api-reference) · [Matching](#driver-matching-and-locking)

</div>

---

## What is Dispatch?

> **Live deployment:** [https://dispatch-five-dun.vercel.app](https://dispatch-five-dun.vercel.app) ([API docs](https://dispatch-five-dun.vercel.app/docs) · [Health check](https://dispatch-five-dun.vercel.app/health))
>
> **Deployment check · 23 December 2026** — The public demo loaded the map, opened a guest session and returned a fare quote. Its health endpoint reported PostgreSQL and no offline handlers. The deployed home screen still uses the earlier sign-in layout, and the published OpenAPI specification does not list `/api/chat`. The screenshots and API table below describe this checkout.
>
> **The Vercel demo does not use Kafka, Redis or Socket.IO.** Dispatch matches drivers inside the serverless function. While signed in, the browser polls `/api/state` every three seconds for ride updates.
>
> Keep `DISPATCH_STACK=0` and `DISPATCH_SOCKET=0` on Vercel. The default Kafka and Redis addresses point to localhost, and the Docker service names resolve only inside the Compose network. Vercel cannot reach your local containers. Only the long-running Node server attaches Socket.IO.

Dispatch is a local ride-hailing simulator with eight Bhopal stops. A rider chooses a route, gets a time-limited fare and can follow the trip through pickup, travel and payment. A driver can set availability, accept or decline offers and review earnings.

For local development, the standalone app uses SQLite and local matching. [Run the full stack in Docker](#4-run-dispatch-in-docker-desktop) to try PostgreSQL, Kafka search events, Redis geospatial queries and Socket.IO updates. All deployments simulate payments.

## Application preview

These screenshots follow a simulated trip from New Market to Rani Kamlapati using local sample data and the offline city diagram. Select a screenshot to see the full-size view.

### Home page

![Home page in light mode](docs/screenshots/Home.png)

### Book a ride

![Book a ride in dark mode](docs/screenshots/Book.png)

### Track a ride

![A simulated car travelling to Rani Kamlapati with the driver chat open](docs/screenshots/Track.png)

### Simulated checkout

![Simulated checkout in dark mode](docs/screenshots/Payment.png)

### Driver dashboard

![Driver dashboard in light mode](docs/screenshots/Driver.png)

### Operations dashboard

![Operations dashboard in dark mode](docs/screenshots/Admin.png)

| Screen | What to try in the app |
| --- | --- |
| Home | Start as a guest or register as a rider or driver. |
| Book | Choose New Market and Rani Kamlapati. Compare the route, demand multiplier and total. |
| Track | Watch the simulated driver reach the pickup and travel to the destination. |
| Payment | Simulate a failure, retry and download a demo receipt. |
| Driver | Change stops, go online and accept a manual ride. |
| Admin | Review paid fares, online drivers and the last seven days of bookings. |

### Mobile layout

<p>
  <img src="docs/screenshots/Mobile.png" width="320" alt="Mobile route picker with guest access and city map" />
  <img src="docs/screenshots/Signup.png" width="320" alt="Mobile registration with rider and driver account options" />
</p>

### Dark mode

The app follows your device theme on first visit. Use **Dark** or **Light** in the header to override it. The choice stays in the browser for that origin, including the admin dashboard. The offline city diagram and street map both adapt to your selection.

---

## Architecture

The diagram and worker descriptions below cover the **Docker full stack**. On Vercel, the gateway calls service handlers in the same function.

![Dispatch architecture showing the React client, Express gateway, six service processes, shared database, Kafka and Redis](docs/architecture.svg)

The gateway handles browser traffic. The ride service stores the booking, and the matching service uses Kafka and Redis to find and reserve a driver. The notification service verifies socket sessions. After a ride changes, the gateway refreshes the rooms for the rider and affected drivers.

### Services and pages

The gateway supervises six Node.js child processes. They communicate through local IPC and share a transactional database. Only the gateway exposes the application port. The auth worker initializes the schema before the remaining workers start.

| Directory in backend | Responsibility |
| --- | --- |
| api-gateway | HTTP routing, session verification, Socket.IO connections and worker supervision |
| auth-service | Guest access, registration, bcrypt password hashing and JWT issuance |
| ride-service | Quotes, bookings, trip transitions, simulated driver chat and SQL dashboard totals |
| location-service | Driver stop and online status |
| matching-service | Kafka publishing and consumption, Redis searches and assignment in full-stack mode |
| payment-service | Online simulation, retries and payment references |
| notification-service | Socket authentication and session expiry information |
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

### 1. Open the project in VS Code

Install Node.js 22.x (22.17 or later) with npm. In VS Code choose **File → Open Folder**, select the Dispatch folder containing package.json, then choose **Terminal → New Terminal**. The commands below work in Command Prompt, Git Bash and standard macOS or Linux terminals. On Windows, select **Command Prompt** from the terminal dropdown if you prefer it.

Install dependencies once per checkout.

```sh
npm ci
```

### 2. Configure the environment

Open [environment/.env.example](environment/.env.example) and save a copy as **environment/.env**. If the private file already exists, edit it directly. The first server start also creates it from the template if missing. Existing values are preserved.

| Setting | Default | Purpose |
| --- | --- | --- |
| DISPATCH_ENGINE | sqlite | Choose sqlite or postgres |
| DISPATCH_DB | dispatch.db | SQLite file relative to the project root |
| DISPATCH_DATABASE_URL | empty | Your private SSL-enabled Neon connection URL |
| DISPATCH_STACK | 0 | Set to 1 for Redis, Kafka and Socket.IO |
| DISPATCH_SOCKET | 0 | Enable Socket.IO independently on a local Node server |
| JWT_SECRET | generated locally | Session signing key, required in production |
| ADMIN_KEY | generated locally | Separate URL-safe operator key, required in production |
| GROQ_API_KEY | empty | Optional server-side key for simulated driver chat |
| DISPATCH_CHAT_MODEL | llama-3.3-70b-versatile | Groq model for driver replies |
| PORT | empty | Optional local port. Defaults to 4141 for SQLite or 4142 for PostgreSQL |

Production and Vercel require separate JWT_SECRET and ADMIN_KEY values. Generate each independently with `node -p "require('node:crypto').randomBytes(32).toString('hex')"` and save them in the deployment environment. Neither may reuse the database URL. Local development generates temporary values when blank, so sessions and private dashboard links expire on restart.

POST /auth and POST /guest each allow 10 requests per client IP per minute. The shared database stores hashed client identifiers. A 429 response includes Retry-After.

Keep local secrets in environment/.env only. Git ignores this file. The example stays blank for other developers. Restart the server after changes. Variables already set in your terminal take precedence.

### 3. Start the local demo

Leave the defaults in place. No Docker or database account is required.

```sh
npm start
```

Open [Dispatch](http://127.0.0.1:4141) and choose **Ride as a guest**. The command builds React and starts the gateway and six workers. If a port is occupied, use the actual URL printed in the terminal. Stop the app with **Ctrl+C** before switching modes.

### 4. Run Dispatch in Docker Desktop

Use Linux containers. Set DISPATCH_DATABASE_URL in environment/.env to your dedicated Neon PostgreSQL URL with SSL enabled. Keep JWT_SECRET and ADMIN_KEY distinct. Compose reads this file at runtime. The image excludes local environment files and databases.

From the project root, run

```sh
docker compose --profile full up --build -d --wait --wait-timeout 240
docker compose --profile full ps
```

Open [Dispatch](http://127.0.0.1:4142) or [health](http://127.0.0.1:4142/health). Compose starts Redis and Kafka before the app. The app runs the gateway and six workers in one container and applies the schema to Neon. No separate npm start is needed.

Use `docker compose --profile full logs --tail 80 app` for startup errors and `docker compose --profile full stop` to stop the containers.

### Alternative with Node on the host and infrastructure in Docker

Start Docker Desktop. In **environment/.env** use these settings and replace the placeholder with your own Neon URL. Only enter the URL in your editor.

```dotenv
DISPATCH_ENGINE=postgres
DISPATCH_DATABASE_URL="YOUR_NEON_CONNECTION_STRING"
DISPATCH_STACK=1
PORT=4142
```

Use a dedicated Neon database with sslmode=require or sslmode=verify-full. The server applies [schema.sql](schema.sql) and seeds four demo drivers on first use. SQLite and PostgreSQL keep separate records. Avoid Prisma db push because the SQL schema defines partial indexes and constraints.

Run these commands in order. Wait for the smoke test to print PASS before starting the app.

```sh
npm run db:generate
npm run infra:up
npm run test:stack
npm start
```

The smoke test uses a temporary SQLite database. The full app then uses your configured Neon database. Open [Dispatch](http://127.0.0.1:4142), [worker health](http://127.0.0.1:4142/health) or [Swagger UI](http://127.0.0.1:4142/docs). The private dashboard link appears in the terminal.

**For later runs**, start Docker Desktop and run the following. Your saved database URL is loaded automatically.

```sh
npm run infra:up
npm start
```

**Neon without Docker** is also supported. Set DISPATCH_STACK=0, run npm run db:generate once and use npm start.

### 5. Stop services and run tests

Stop a host Node process with **Ctrl+C**. Use `npm run infra:stop` for infrastructure-only Compose or `docker compose --profile full stop` for the three-container setup.

Run `npm test` for the isolated SQLite suite. Run `npm run test:stack` with Redis and Kafka running to check driver matching, driver leases and Socket.IO.

### Deploy the serverless demo on Vercel

Use the repository root and the checked-in [vercel.json](vercel.json). The build runs `npm run build` to generate Prisma Client and bundle the React app. Set the following in Vercel before deploying.

| Setting | Value |
| --- | --- |
| DISPATCH_ENGINE | postgres |
| DISPATCH_DATABASE_URL | Private Neon URL with SSL enabled |
| DISPATCH_STACK and DISPATCH_SOCKET | 0 for each |
| JWT_SECRET and ADMIN_KEY | Two different secrets generated independently |
| GROQ_API_KEY | Optional. Without it, chat uses fixed replies. |

After deploying, check [health](https://dispatch-five-dun.vercel.app/health) for `offline: []`, PostgreSQL and `stack: false`. The service IDs can match because the handlers share a process. Open [Swagger UI](https://dispatch-five-dun.vercel.app/docs) and look for `POST /api/chat`. Then try a guest quote. Health alone does not verify booking, payment or the AI provider.

## Testing the flow

**Solo ride.** Choose Ride as a guest, select two distinct stops and keep Simulated driver enabled. Select online payment and book. Drivers respond in 2 to 8 seconds, wait briefly at pickup and take longer on longer routes. The car eases into motion and occasionally pauses in traffic. Try a failed payment followed by a successful retry. Look for the receipt in ride history.

**Simulated drivers.** Aman accepts quickly. Neha drives at a relaxed pace. Ravi sometimes declines when another bot is available, at most once per booking. Zoya waits longer at pickup.

**Driver chat.** After acceptance, ask a question such as “Kahan ho?” or “What's the fare?” Chat is available only to the rider during the simulated trip. The conversation stays in the current tab until the ride ends or you reload. Fixed replies work without an API key and during provider outages.

To enable Groq replies, set `GROQ_API_KEY` in the private `environment/.env` or server deployment settings and restart the app. Docker users can run `docker compose --profile full up -d --build --no-deps app`. The default model is `llama-3.3-70b-versatile`; set `DISPATCH_CHAT_MODEL` to change it. Each question sends the current message, simulated driver profile, stop names, fare and ride status to Groq. Avoid personal information. API usage may incur charges.

**Two-person demo.** In one tab register a driver, select a stop and go online. In a separate tab register a rider or use guest mode. Turn off Simulated driver and book. In the driver tab accept the offer, confirm arrival, start the ride and finish. A rejected or expired offer skips that driver for that booking.

**Operations.** Local development prints a private dashboard link. Docker and production suppress it. For those deployments, configure `ADMIN_KEY` and open `/admin#<ADMIN_KEY>` on the app origin. Keep this link private. The dashboard clears the URL fragment and stores the key in the current tab until you exit. Restarting rotates only automatically generated keys.

Paid fares include completed, settled demo rides. Online totals include simulated drivers. The chart counts booking requests by day in India time, including cancellations. The dashboard refreshes every five seconds.

---

## API reference

Open **/docs** on the running server for Swagger UI, or **/openapi.json** for the OpenAPI specification. Requests in Swagger affect the running database. For a sandbox session, start SQLite, execute POST /guest and use the returned token in Authorize. Database URLs never belong in Swagger.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | /health | Worker process IDs, availability and configured database mode |
| POST | /guest | Issue a guest token |
| POST | /auth | Register or sign in |
| GET | /api/state | Active trip, pending checkout, earnings, stops, drivers and up to ten finished rides. Pass `?before=<nextBefore>` for older rides. |
| POST | /api/chat | Send `{"id":1,"message":"Kahan ho?"}` as the rider during an accepted, arrived or ongoing simulated trip. Limit of 15 messages per minute per rider. |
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

## Performance and troubleshooting

The rider sees a direct-distance estimate before the server confirms road distance and demand pricing. Booking requires a server quote. Route geometry is cached in memory and, with the stack enabled, in Redis for one hour. The OSRM request timeout is two seconds, plus any rate-limit wait. A failed lookup falls back to direct distance.

In the full stack, ride and driver changes wake the workers. Idle workers reconcile every 30 seconds. Connected clients use Socket.IO updates with a 30-second backup refresh. Without a socket connection, including on Vercel, signed-in clients poll every three seconds.

To inspect latency, open browser DevTools → Network and select a request such as `/auth` or `/api/quote`. The `Server-Timing` header reports gateway processing time in milliseconds, including downstream service calls until headers are sent. The terminal logs routes taking 500 ms or more without request bodies or credentials. The `db` value measures time in the data layer, including connection waits, transactions and result processing. The `route` value measures route lookup, including cache and rate-limit waits. These run in parallel for fare requests, so their times overlap.

## Driver matching and locking

On Vercel and in standalone mode, the ride service scores available drivers by approximate distance minus a rating adjustment. The following sequence and Kafka topics apply only to the full stack.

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
| dispatch.search.smoke | matching-smoke | Isolated smoke test |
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
  Riding --> Cancelled : Manual rides only
  Searching --> Cancelled
  Offered --> Cancelled
  Accepted --> Cancelled
  Arrived --> Cancelled
  Completed --> [*]
  Cancelled --> [*]
```

An unmatched search expires after two minutes. A manual driver offer expires after 60 seconds. Riders can cancel a manual ride even after the trip starts.

## Fares, maps and payment simulation

The base fare is ₹45 plus ₹16 per road kilometre, rounded to rupees. Demand is calculated separately for simulated and manual trips. Divide the active trips plus the new request by online drivers, using at least one as the denominator.

| Demand | Multiplier |
| --- | --- |
| Up to 75% | 1× |
| Above 75% through 100% | 1.25× |
| Above 100% | 1.5× |

A 5.1 km ride at standard demand costs ₹127. The booked fare stays fixed. If routing fails, Dispatch labels the direct-distance estimate. The optional GPS button uses one browser location fix to suggest a stop within 5 km. Raw GPS coordinates stay in the browser. Map tiles come from OpenStreetMap, and selected stop coordinates go to the public OSRM demo router.

Cash settlement occurs when the ride finishes. Online checkout supports simulated success, failure and retry. No card details, payment accounts or real transfers are involved.

## Future Improvements

- Implement dynamic surge pricing.
- Add driver and rider rating systems.
- Introduce scheduled ride bookings.
- Improve real-time ride analytics.

## Troubleshooting and limits

- **A worker stopped.** The gateway retries up to four restarts in one minute. Check the ride before retrying a write. Health checks report process responsiveness, not third-party availability.
- **A quote expired.** Wait for the next quote after a route change or a ride worker restart.
- **The street map is missing.** Use the offline diagram. Route previews and street tiles require connectivity.
- **Testing locally.** The test suite uses an isolated temporary SQLite database. It deliberately stops a payment worker to verify recovery and duplicate payment protection.
- **Deployment scope.** SQLite serializes writes. PostgreSQL uses generated IDs, row locks and guarded ride updates. The global advisory lock is limited to schema setup. Finished rides omit route points from state responses, and the operations dashboard uses SQL aggregates. It does not provide continuous GPS tracking, independent service deployment or live payments.

---
