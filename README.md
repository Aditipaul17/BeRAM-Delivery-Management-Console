# BeRam — Delivery Management Console

A full-stack food & grocery delivery operations console (inspired by Swiggy/Zomato ops panels) featuring a strict server-side order state machine, PostgreSQL row-locked auto-assignment, a 2-active-order rider cap, 2-minute auto-cancellation, a 1-second server-side rider movement simulation, Socket.IO real-time streaming with 5s polling fallback, and an interactive OpenStreetMap + Leaflet dashboard.

## Live Links & Demo

- **Live Frontend (Vercel):** https://be-ram-delivery-management-console.vercel.app
- **Live Backend API (Render):** https://beram-delivery-api.onrender.com
- **Health Check:** https://beram-delivery-api.onrender.com/health
- **Demo Video (4 min):** `https://youtu.be/your-demo-video-id` _(placeholder — record on live site using [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md))_

---

## Tech Stack

- **Backend:** Node.js, Express, PostgreSQL (`pg`), JWT, `bcrypt`, `zod`, `helmet`, `express-rate-limit`, `cors`, `socket.io`
- **Frontend:** React (Vite), Tailwind CSS, `react-leaflet` + OpenStreetMap (no API key required), `socket.io-client`, `lucide-react`
- **Testing & CI:** Jest, Supertest, GitHub Actions (`.github/workflows/ci.yml`), Node smoke test (`scripts/smoke-test.js`)
- **Containers & Deployment:** Docker + `docker-compose.yml`, Vercel (`frontend/vercel.json`), Render ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md))

---

## Folder Structure

```text
BeRam/
├── .github/workflows/ci.yml    # GitHub Actions CI (backend Jest + frontend Vite build)
├── .gitignore                  # Ignores node_modules, dist, .env, logs
├── docker-compose.yml          # PostgreSQL + Backend + Nginx Frontend
├── README.md
├── scripts/
│   └── smoke-test.js           # Live API & RBAC verification script
├── docs/
│   ├── CODE_WALKTHROUGH.md     # Beginner-friendly walkthrough of core server logic
│   ├── DEPLOYMENT.md           # Step-by-step Render + Vercel deployment checklist
│   ├── DEMO_SCRIPT.md          # 4-minute demo video script
│   └── INTERVIEW_PREP.md       # 15 interview Q&As tailored to this codebase
├── backend/
│   ├── .env.example
│   ├── Dockerfile
│   ├── package.json
│   ├── scripts/seed.js         # Idempotent seed + --reset flag (Nagpur demo dataset)
│   ├── src/
│   │   ├── app.js              # Helmet, CORS, /health, /auth, /api routes, error handler
│   │   ├── server.js           # HTTP + Socket.IO boot, job startup, graceful shutdown
│   │   ├── config/             # env.js, db.js (Pool + SSL + withTransaction)
│   │   ├── db/                 # schema.sql (tables + indexes), init.js (`npm run migrate`)
│   │   ├── jobs/               # autoCancel.job.js (5s), riderSimulation.job.js (1s)
│   │   ├── middleware/         # auth.js (JWT/RBAC/ownership), validate.js (Zod), errorHandler.js
│   │   ├── routes/             # auth, orders, riders, riderSelf, stores, stats
│   │   ├── services/           # orderStateMachine, assignment, order, socket
│   │   └── utils/              # geo.js (haversineDistanceKm, stepTowards)
│   └── tests/                  # 6 Jest suites (28 tests)
└── frontend/
    ├── .env.example
    ├── Dockerfile
    ├── nginx.conf
    ├── vercel.json             # SPA rewrites so page refresh never 404s
    └── src/
        ├── api/client.js       # REST client (/auth, /api) + Socket.IO connector
        ├── context/AuthContext.jsx
        ├── components/         # Sidebar, OrderCard, LiveMap, OrderDetailPanel, Kanban, Reports
        └── pages/              # LoginPage, AdminDashboard, RiderDashboard
```

---

## Local Setup

### Option A: Local Node.js + PostgreSQL

1. **Create database** `delivery_console` in PostgreSQL.
2. **Backend:**
   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm run migrate
   npm run seed
   npm run dev
   ```
   Backend starts on `http://localhost:5000` (`GET /health` returns `{"status":"ok"}`).
3. **Frontend:**
   ```bash
   cd frontend
   cp .env.example .env
   npm install
   npm run dev
   ```
   Frontend starts on `http://localhost:5173`.

### Option B: Docker Compose

```bash
docker compose up --build -d
# Populate initial demo data inside the backend container:
docker compose exec backend npm run seed
```

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:5000`

---

## Seeding & Demo Logins

`npm run seed` (in `backend/`) is **idempotent**—safe to run multiple times without duplicating data. Pass `--reset` to truncate and recreate the full dataset (`npm run seed -- --reset`). Works with both local PostgreSQL and SSL-enabled Render PostgreSQL (`DB_SSL=true`).

It creates **1 Admin**, **6 Nagpur stores**, **10 riders**, and **200 orders** across all 6 statuses, and prints:

| Role | Email | Password |
| :--- | :--- | :--- |
| **ADMIN** | `admin@beram.delivery` | `Admin@123` |
| **RIDER (Demo #1)** | `rider1@beram.delivery` | `Rider@123` |
| **RIDERS (#2–#10)** | `rider2@beram.delivery` … `rider10@beram.delivery` | `Rider@123` |

---

## Tests & Smoke Check

```bash
# Run all 6 Jest unit/concurrency/security suites (28 tests)
cd backend
npm test

# Run live smoke test against local or deployed backend
node ../scripts/smoke-test.js http://localhost:5000
```

---

## Architecture Overview

1. **Single State Machine (`transitionOrder`):** Every status change—from REST endpoints, the auto-cancel job, and the simulation loop—goes through `transitionOrder()` in `backend/src/services/orderStateMachine.js`, enforcing `placed → accepted → rider_assigned → picked_up → delivered` and limiting cancellation to `placed` or `accepted`.
2. **Concurrency-Safe Auto-Assign & 2-Order Limit:** When an order is accepted, `assignNearestRiderInTx()` locks candidate available riders in deterministic `id` order (`SELECT ... FOR UPDATE`), computes Haversine distances to the store, assigns the nearest rider with `< 2` active orders, and updates `riders.is_available`. When any order completes or cancels, `assignWaitingAcceptedOrders()` immediately dispatches queued `accepted` orders (oldest first).
3. **Server-Side Jobs & Single-Instance Simulation:** `autoCancel.job.js` runs every 5s with `FOR UPDATE SKIP LOCKED` to cancel `placed` orders older than 2 minutes without clashing with a simultaneous accept. `riderSimulation.job.js` runs as a singleton loop per process every 1s, advancing active riders toward the store and customer with clamped steps (`stepTowards`), emitting live coordinates over Socket.IO, and batch-persisting positions every 2 ticks.
4. **Scoped Real-Time Updates:** Socket.IO authenticates JWTs at handshake, places admins in `'admins'` and riders in `'rider:<riderId>'`, and serves as the frontend's primary channel with automatic 5s polling fallback only when disconnected.

For detailed explanations and interview prep, see [docs/CODE_WALKTHROUGH.md](docs/CODE_WALKTHROUGH.md), [docs/INTERVIEW_PREP.md](docs/INTERVIEW_PREP.md), and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
