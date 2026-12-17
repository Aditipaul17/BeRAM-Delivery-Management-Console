# Interview Prep — 15 Questions & Answers

Concise, code-accurate answers you can use on a technical call when walking through this repository.

---

### 1. How do you guarantee an order can never skip a step or move backwards?
Every single status update—from REST endpoints, the auto-cancel job, and the simulation loop—must call `transitionOrder(client, orderId, toStatus)` in `backend/src/services/orderStateMachine.js`. It locks the order row with `FOR UPDATE`, checks the frozen `ALLOWED_TRANSITIONS` map via `assertTransition`, and rejects invalid transitions with HTTP `400`. There is no direct `UPDATE orders SET status = ...` anywhere else.

### 2. Why did you enforce role and ownership checks on the backend if the UI hides buttons?
Frontend UI controls can be bypassed with `curl` or modified client code. In `backend/src/app.js` and the route files, every `/api/*` route passes through `authenticate` (JWT verification) and `requireRole('ADMIN' | 'RIDER')`. For single-order reads (`GET /api/orders/:id`), `assertOrderOwnership(order, req.user)` verifies `order.rider_id === req.user.riderId` for riders, returning `403` otherwise.

### 3. How does the 2-active-order rider limit stay safe under concurrent requests?
Inside `assignNearestRiderInTx` (`backend/src/services/assignment.service.js`), we run inside a PostgreSQL transaction (`BEGIN ... COMMIT`) and lock candidate available riders using `SELECT ... FROM riders WHERE is_available = TRUE ORDER BY r.id ASC FOR UPDATE`. Concurrent transactions serialize on those row locks, count fresh active orders, and update `riders.is_available = (newActiveCount < 2)` before committing—making it impossible to exceed 2 active orders.

### 4. How do you avoid deadlocks when locking multiple rider rows?
We always acquire row locks in deterministic ascending ID order (`ORDER BY r.id ASC FOR UPDATE`). Because every transaction locks riders in the exact same order, circular lock waits cannot occur.

### 5. What happens when Admin accepts an order and all riders already have 2 active orders?
`acceptOrder` transitions the order from `placed` to `accepted`. `assignNearestRiderInTx` sees no eligible riders and returns `{ assigned: false }`, so the order stays in `accepted` (with `rider_id = NULL`). As soon as any rider delivers an order or an assigned order is cancelled, `assignWaitingAcceptedOrders()` queries `accepted` orders oldest-first (`ORDER BY accepted_at ASC, created_at ASC FOR UPDATE SKIP LOCKED`) and assigns them.

### 6. How does the 2-minute auto-cancel job avoid clashing with a simultaneous Admin Accept?
`runAutoCancelTick` (`backend/src/jobs/autoCancel.job.js`) selects stale `placed` orders using `FOR UPDATE SKIP LOCKED`. If an Admin's `acceptOrder` transaction already holds the row lock on that order, PostgreSQL immediately skips that row instead of blocking or colliding with the accept.

### 7. Why does the rider simulation clamp the final step?
Without clamping, moving a fixed step size (e.g., `0.25 km`) toward a target that is `0.10 km` away would overshoot past the destination and cause the rider to oscillate around the pin forever. `stepTowards()` in `backend/src/utils/geo.js` checks `if (distanceKm <= stepKm || distanceKm < 0.005)` and snaps `(lat, lng)` directly to `(targetLat, targetLng)` with `arrived: true`.

### 8. What happens if the server restarts while riders are mid-delivery?
It is restart-safe. Rider coordinates and order statuses (`rider_assigned`, `picked_up`) live in PostgreSQL. On boot, `riderPositionCache` is empty, so `advanceRiderStep` reads the persisted `(lat, lng)` from the `riders` table and continues moving toward the store or customer without losing progress.

### 9. Why do you batch DB coordinate writes in the simulation instead of writing every 1s for every rider?
Emitting `rider:location` over Socket.IO every 1s gives smooth UI animation, while batching PostgreSQL `UPDATE riders SET lat, lng` writes every `PERSIST_POSITION_EVERY_TICKS` (2 ticks = 2s) reduces unnecessary DB write IOPS. Whenever a rider arrives at a store/customer or the server shuts down (`stopRiderSimulationJob`), positions are persisted immediately.

### 10. Why do you document that the backend must run as a single instance?
The simulation loop (`startRiderSimulationJob`) and `riderPositionCache` run inside the Node process. Running 2+ web replicas would run duplicate simulation loops moving riders twice as fast and out of sync. To scale horizontally in the future, you would extract the simulation into a dedicated worker service backed by Redis pub/sub (`@socket.io/redis-adapter`).

### 11. How is Socket.IO secured so riders don't see fleet-wide or other riders' data?
`authenticateSocketHandshake` (`backend/src/services/socket.service.js`) verifies the JWT during the Socket.IO handshake and rejects invalid/missing tokens before connection. `registerSocketConnection` places `ADMIN` sockets in `'admins'` and `RIDER` sockets strictly in `'rider:<riderId>'`. Events are emitted only to `'admins'` and the owning `'rider:<rider_id>'` room.

### 12. How do you prevent duplicate updates between Socket.IO and polling on the frontend?
In `AdminDashboard.jsx` and `RiderDashboard.jsx`, the 5-second `setInterval` polling `useEffect` checks `if (socketConnected) return undefined;`—so polling only runs as an automatic fallback when the WebSocket is disconnected.

### 13. Why is the Leaflet map memoized instead of re-rendering normally?
Rider coordinates update every second. Wrapping `LiveMap`, `MemoizedStoreMarker`, and `MemoizedRiderMarker` in `React.memo`, reusing pre-built `L.divIcon` constants, and gating `MapViewportSync` on `focusKey` ensures markers update their positions in place without tearing down the map or resetting the admin's pan/zoom.

### 14. How did you validate inputs and handle errors cleanly?
All incoming bodies, route params, and query strings pass through Zod middleware (`backend/src/middleware/validate.js`), returning `400 VALIDATION_ERROR` with field details. All unhandled errors funnel to `errorHandler` (`backend/src/middleware/errorHandler.js`), which hides stack traces whenever `NODE_ENV !== 'development'`.

### 15. How did you test the 2-order concurrency limit without needing a live Postgres server in CI?
`backend/tests/riderLimit.test.js` uses a deterministic transactional DB mock that implements row-level mutexes for `SELECT ... FOR UPDATE`. Firing **10 simultaneous `Promise.all` accepts** against 1 rider (and across 3 riders) verifies that the row-locking transaction logic serializes correctly and never exceeds 2 active orders per rider.
