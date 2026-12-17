# BeRam — Delivery Management Console

A full-stack food & grocery delivery operations console (inspired by Swiggy/Zomato ops panels) featuring strict server-side order state validation, PostgreSQL row-locked auto-assignment, real-time rider movement simulation, Socket.IO live streaming with polling fallback, and an interactive OpenStreetMap + Leaflet dashboard.

## Live Demo

- **Frontend (Vercel)**: `https://your-vercel-app.vercel.app` _(placeholder)_
- **Backend API (Render)**: `https://your-render-api.onrender.com` _(placeholder)_

---

## Folder Structure

```text
BeRam/
├── .github/workflows/ci.yml    # GitHub Actions CI (Jest + Vite build)
├── backend/
│   ├── scripts/seed.js         # Seed 1 admin, 6 stores, 10 riders, 200 orders (Nagpur)
│   ├── src/
│   │   ├── config/             # Environment & PostgreSQL pool/transaction helpers
│   │   ├── db/                 # schema.sql & idempotent schema initializer
│   │   ├── jobs/               # Server-side auto-cancel & 1s rider movement simulation
│   │   ├── middleware/         # JWT auth, server-side RBAC, error handling
│   │   ├── routes/             # /login, /api/orders, /api/riders, /api/rider, /api/stores, /api/stats
│   │   ├── services/           # State machine, nearest-rider assignment, Socket.IO emitter
│   │   └── utils/              # Haversine distance & step interpolation
│   └── tests/                  # Jest tests (status transitions, 2-order limit, RBAC)
├── frontend/
│   └── src/
│       ├── api/                # REST client + Socket.IO connector
│       ├── components/         # Sidebar, OrderCard, LiveMap, Kanban, Reports, Modals
│       ├── context/            # AuthContext (JWT session)
│       └── pages/              # LoginPage, AdminDashboard, RiderDashboard
└── docker-compose.yml          # Postgres + Backend + Nginx Frontend stack
```

---

## Local Setup

### Option A: Local Node.js + PostgreSQL

1. **Database**: Ensure PostgreSQL is running and create a database named `delivery_console`.
2. **Backend**:
   ```bash
   cd backend
   cp .env.example .env
   npm install
   npm run seed
   npm run dev
   ```
   Backend starts on `http://localhost:5000`.
3. **Frontend**:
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
# Seed the database inside the running backend container:
docker compose exec backend npm run seed
```

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:5000`

---

## Seeding & Demo Logins

Run `npm run seed` inside `backend/`. This resets and populates **1 Admin**, **6 Nagpur stores**, **10 riders**, and **200 orders** across all statuses, then prints the credentials:

| Role | Email | Password |
| :--- | :--- | :--- |
| **ADMIN** | `admin@beram.delivery` | `Admin@123` |
| **RIDER #1..#10** | `rider1@beram.delivery` … `rider10@beram.delivery` | `Rider@123` |

---

## Running Tests

```bash
cd backend
npm test
```

Tests verify:
- Strict order status state machine (no skipping, no backwards transitions, cancel allowed only on `placed` or `accepted`)
- Input validation bounds (`store_id`, `customer_lat`, `customer_lng`, `amount`)
- Rider 2-active-order cap & concurrent transaction row-locking race-condition safety
- Server-side JWT & role-based access control (`ADMIN` vs `RIDER`)

---

## Architecture Notes

### 1. Order Status State Machine
Every order moves strictly forward along:
`placed` → `accepted` → `rider_assigned` → `picked_up` → `delivered`

Cancellation is permitted **only** when status is `placed` or `accepted`. All transition rules live on the server in `orderStateMachine.js` and are checked inside PostgreSQL transactions before updating any row—frontend buttons never bypass validation.

### 2. Auto-Assign & Concurrency-Safe 2-Order Limit
When an admin accepts a `placed` order:
1. Inside a single PostgreSQL transaction (`BEGIN` ... `COMMIT`), the order moves to `accepted`.
2. Candidate available riders are locked with `SELECT ... FROM riders WHERE is_available = TRUE ORDER BY id ASC FOR UPDATE`. Locking in deterministic ID order prevents deadlocks, while `FOR UPDATE` serializes concurrent assignment transactions so two simultaneous accepts cannot push a rider over **2 active orders**.
3. The server computes the Haversine distance from each eligible rider (`active_orders < 2`) to the order's store and picks the nearest rider, moving the order to `rider_assigned` and updating `riders.is_available = (active_count + 1 < 2)`.
4. If all riders are at capacity (`2/2`), the order stays `accepted` and is automatically retried the moment any rider finishes a delivery.

### 3. Auto-Cancel & 1-Second Rider Movement Simulation
- **Auto-Cancel Job**: Runs every 5 seconds on the server (`autoCancel.job.js`) and cancels any `placed` order older than 2 minutes, broadcasting the update via Socket.IO.
- **Rider Movement Simulation**: Runs every 1 second (`riderSimulation.job.js`). For each rider with active orders, the server steps their `(lat, lng)` toward their current target using `stepTowards` (store first when `rider_assigned`, customer next when `picked_up`). Reaching the store transitions the order to `picked_up`; reaching the customer transitions it to `delivered`, frees a slot on the rider, persists the coordinates, emits `rider:location` and `order:updated` over Socket.IO, and retries any waiting `accepted` orders.

---

## Deployment Notes (Vercel + Render)

- **Backend + Postgres on Render**: Provision a Render PostgreSQL database and a Node Web Service rooted at `/backend` (`npm install`, `npm start`), setting `DATABASE_URL`, `DB_SSL=true`, `JWT_SECRET`, and `CORS_ORIGIN=https://your-vercel-app.vercel.app`.
- **Frontend on Vercel**: Import the repo with Root Directory `/frontend`, Framework Preset `Vite`, and set `VITE_API_URL=https://your-render-api.onrender.com`. `frontend/vercel.json` handles SPA routing.
