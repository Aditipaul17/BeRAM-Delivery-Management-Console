# 4-Minute Demo Video Script

**Goal:** Show all core flows end-to-end (Create Order, Accept, Auto-Assign, 2-Order Limit, Auto-Cancel, Live Rider Movement to Delivery, and Rider View) in under 4 minutes.

---

## 0:00 – 0:35 | Intro & Admin Login
- Open the deployed/local frontend (`http://localhost:5173`).
- Show the **Demo Admin** login pill (`admin@beram.delivery`) and sign in.
- Briefly point out the three-column logistics layout:
  - **Left Sidebar:** Profile, `Dashboard`, `Orders`, `Riders`, `Tracking`, `Reports`, and the coral `Create new order` button.
  - **Middle Column:** Order cards with `On Route` / `Waiting` chips, ETA, stop timeline, `Active / Inactive / All` filter chips, search, and pagination across 200 seeded Nagpur orders.
  - **Right Panel:** Live route map with `#E8556D` polyline, progress bar, and action buttons.

## 0:35 – 1:15 | Create Order, Accept & Auto-Assign
- Click **`Create new order`** at the bottom of the sidebar.
- Pick a Nagpur store (e.g., *Sitabuldi Central Kitchen*), click a quick zone (*Dharampeth*), enter amount `450`, and submit.
- Show the new order card appear in `placed` status (`Waiting` chip).
- Click **`Accept Order`** in the right detail panel.
- Highlight the toast notification: *"Order #... accepted & assigned to ..."*—the backend picked the nearest free rider using Haversine distance inside a PostgreSQL transaction and moved the status straight to `rider_assigned`.

## 1:15 – 2:00 | Live 1-Second Rider Movement to Delivery
- Keep the newly assigned order selected and switch to **`Tracking`** tab briefly, then back to the order route map.
- Point out the pulsing coral rider marker moving every 1 second along the route toward the store.
- When the rider snaps onto the store marker, show the status automatically flip to **`picked_up`** and the progress bar jump to **85%**.
- Watch the rider head toward the customer pin; on arrival, the status turns **`delivered`** (**100%**), freeing the rider slot and automatically triggering the retry queue for any waiting `accepted` orders.

## 2:00 – 2:45 | 2-Order Rider Limit & Queueing
- Open the **`Riders`** tab and show riders with `Active Load: 2 / 2` marked `Full` (`is_available = false`).
- Explain that row-level locking (`SELECT ... FOR UPDATE`) enforces this cap atomically even under concurrent accepts, and if all riders are at `2/2`, accepting a new order keeps it in `accepted` with a warning toast until a rider completes a delivery.
- Switch briefly to **Kanban** view and **`Reports`** tab to show live status counts, orders per rider, average delivery time, and cancel rate.

## 2:45 – 3:20 | 2-Minute Auto-Cancel Job
- Create another test order (`placed`), or point to a `placed` order approaching 2 minutes old.
- Explain that the server-side `autoCancel.job.js` polls every 5 seconds with `FOR UPDATE SKIP LOCKED` and automatically cancels any `placed` order older than 2 minutes without clashing with manual accepts, updating the UI immediately via Socket.IO.

## 3:20 – 4:00 | Rider Console & Security Wrap-Up
- Sign out and click **Demo Rider #1** (`rider1@beram.delivery`) to log in as a `RIDER`.
- Show that the Rider Console displays **only** that rider's assigned orders, `Active Load: X / 2`, and their live GPS route map—and that backend RBAC + ownership middleware blocks riders (`403`) from admin endpoints or other riders' orders.
- Conclude by mentioning the Jest test suite (`28` tests including 10-way concurrency) and `scripts/smoke-test.js`.
