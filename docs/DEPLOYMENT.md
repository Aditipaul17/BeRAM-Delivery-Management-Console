# Deployment Checklist (Render + Vercel)

Use this step-by-step checklist to deploy the **BeRam Delivery Management Console** to production:
- **PostgreSQL + Backend API:** Render (single web service instance — required so the in-process 1s rider simulation loop runs once)
- **Frontend SPA:** Vercel

---

## Step 1: Provision PostgreSQL on Render

1. In the Render Dashboard, click **New + -> PostgreSQL**.
2. Name: `beram-delivery-db` (Free or Starter plan, region close to your backend).
3. After creation, copy:
   - **Internal Database URL** (use this for the Render Web Service)
   - **External Database URL** (use this if seeding from your local machine)

---

## Step 2: Deploy Backend API on Render

1. Click **New + -> Web Service** and connect your GitHub repo (`Aditipaul17/BeRAM-Delivery-Management-Console`).
2. Configure the service:
   - **Root Directory:** `backend`
   - **Runtime:** `Node`
   - **Build Command:** `npm ci`
   - **Start Command:** `npm start`
   - **Instance Count:** **1** (do not scale to >1 replica, as rider movement simulation runs in-process)
   - **Health Check Path:** `/health`
3. Add **Environment Variables**:

| Variable | Example / Value | Notes |
| :--- | :--- | :--- |
| `NODE_ENV` | `production` | Enables strict `JWT_SECRET` check & hides stack traces |
| `PORT` | `10000` | Render sets `PORT` automatically; leave default or `10000` |
| `DATABASE_URL` | `<Render Internal Database URL>` | PostgreSQL connection string |
| `DB_SSL` | `true` | Required for Render PostgreSQL TLS |
| `JWT_SECRET` | `<64-char random hex string>` | Required in production; never commit |
| `JWT_EXPIRES_IN` | `12h` | JWT expiry duration |
| `FRONTEND_URL` | `https://your-app.vercel.app` | Exact Vercel origin (update after Step 3 if needed) |
| `AUTO_CANCEL_SECONDS` | `120` | Cancels unaccepted `placed` orders after 2 minutes |
| `AUTO_CANCEL_INTERVAL_MS` | `5000` | Auto-cancel job interval (5s) |
| `SIMULATION_INTERVAL_MS` | `1000` | Rider movement tick interval (1s) |
| `RIDER_STEP_KM` | `0.25` | Step distance per tick in km |
| `PERSIST_POSITION_EVERY_TICKS` | `2` | Batches DB coordinate writes every 2 ticks |

4. Deploy the service and wait until `/health` returns `{"status":"ok"}`.
5. **Run Seed Once** (via Render Shell, or locally against the **External Database URL**):
   ```bash
   # Inside Render Shell (backend root):
   npm run seed
   ```
   _(Pass `npm run seed -- --reset` only if you want to wipe and recreate all demo data.)_

---

## Step 3: Deploy Frontend on Vercel

1. In Vercel, click **Add New... -> Project** and import the same GitHub repository.
2. Configure Project Settings:
   - **Root Directory:** `frontend`
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **Environment Variables**:

| Variable | Example / Value | Notes |
| :--- | :--- | :--- |
| `VITE_API_URL` | `https://your-backend.onrender.com` | Full HTTPS URL of your Render backend (no trailing slash) |

4. Deploy. `frontend/vercel.json` automatically rewrites all SPA routes to `/index.html` so refreshing never returns 404.
5. **Update Render `FRONTEND_URL`:** Copy your final Vercel URL (e.g. `https://beram-console.vercel.app`) into Render's `FRONTEND_URL` env var and redeploy/restart the Render service so CORS & Socket.IO allow it.

---

## Step 4: Keep-Alive Ping (Optional for Render Free Tier)

Free Render web services sleep after 15 minutes of inactivity (causing ~30s cold starts, handled in the UI with `"Server is waking up..."`). To keep it warm during demos, configure a free uptime monitor (e.g., UptimeRobot or cron-job.org) to ping:
```text
GET https://your-backend.onrender.com/health
```
every 10–14 minutes.

---

## Step 5: Run the Production Smoke Test

From your local terminal (Node 20+), verify login, order listing, and server-side RBAC against your live Render URL:

```bash
node scripts/smoke-test.js https://your-backend.onrender.com
```

All 8 checks should print `PASS` and exit with status `0`.
