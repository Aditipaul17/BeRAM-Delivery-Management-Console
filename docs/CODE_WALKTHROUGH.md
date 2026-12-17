# Code Walkthrough (Plain-Language Guide)

This guide walks through the five core backend mechanisms so you can clearly explain how every rule is enforced on the server.

---

## 1. Order Status State Machine
**File:** `backend/src/services/orderStateMachine.js`  
**Key Functions & Constants:** `ALLOWED_TRANSITIONS`, `canTransition`, `assertTransition`, `assertCanCancel`, `transitionOrder`

### How it works
An order can only move strictly forward along one path:

```text
placed ──▶ accepted ──▶ rider_assigned ──▶ picked_up ──▶ delivered
  │           │
  └───────────┴──▶ cancelled
```

1. `ALLOWED_TRANSITIONS` is a frozen lookup map defining valid next states for every status. Terminal states (`delivered`, `cancelled`) map to `[]`.
2. **One Gateway Function:** Every status mutation in the entire codebase—`acceptOrder`, `cancelOrder`, `assignNearestRiderInTx`, `runAutoCancelTick`, and `advanceRiderStep`—calls `transitionOrder(client, orderId, toStatus, options)`.
3. Inside the caller's PostgreSQL transaction, `transitionOrder`:
   - Runs `SELECT * FROM orders WHERE id = $1 FOR UPDATE` to lock that specific order row so two requests cannot mutate it simultaneously.
   - Calls `assertCanCancel(currentOrder.status)` (if cancelling) and `assertTransition(currentOrder.status, toStatus)`. Any invalid skip (e.g., `placed → delivered`) or backward move throws an `AppError` with HTTP `400`.
   - Sets the matching lifecycle timestamp (`accepted_at`, `picked_up_at`, `delivered_at`, or `cancelled_at`) and sets or clears `rider_id`.

---

## 2. Nearest-Rider Auto-Assign & Retry Queue
**Files:** `backend/src/services/assignment.service.js`, `backend/src/utils/geo.js`  
**Key Functions:** `haversineDistanceKm`, `assignNearestRiderInTx`, `assignWaitingAcceptedOrders`

### How it works
When an admin accepts an order in `acceptOrder()` (`backend/src/services/order.service.js`):
1. Inside `db.withTransaction()`, `transitionOrder` moves the order from `placed` to `accepted`.
2. In the **same transaction**, `assignNearestRiderInTx(client, acceptedOrder)` fetches the store's `(lat, lng)` and locks all riders where `is_available = TRUE` (`ORDER BY r.id ASC FOR UPDATE`).
3. It counts active orders (`status IN ('rider_assigned', 'picked_up')`) per rider, keeps only riders with `< 2` active orders, and calls `haversineDistanceKm(rider.lat, rider.lng, store.lat, store.lng)` to find the shortest straight-line Earth-surface distance.
4. Tie-breaker: shortest distance → fewest active orders → lowest `rider.id`.
5. If an eligible rider exists, `transitionOrder` moves the order to `rider_assigned` with `riderId` and updates `riders.is_available`.
6. **If all riders have 2 active orders:** `assignNearestRiderInTx` returns `{ assigned: false }`, and the order stays safely in `accepted`.
7. **Retry Queue:** Whenever a rider completes a delivery (`advanceRiderStep`) or frees a slot via cancellation (`cancelOrder`), `assignWaitingAcceptedOrders()` queries waiting `accepted` orders (`ORDER BY accepted_at ASC, created_at ASC FOR UPDATE SKIP LOCKED`) and assigns them to newly freed riders oldest-first.

---

## 3. Enforcing the 2-Active-Order Rider Limit Under Concurrency
**File:** `backend/src/services/assignment.service.js`  
**Key Constants & Functions:** `MAX_ACTIVE_ORDERS_PER_RIDER` (`2`), `assignNearestRiderInTx`, `assignSpecificRiderInTx`, `syncRiderAvailabilityInTx`

### Why naive checks fail
If two admins accept two orders at the exact same millisecond, a normal `SELECT COUNT(*)` without row locking lets both transactions read `activeCount = 1`, and both assign a new order—leaving the rider with **3** active orders.

### How our transaction prevents race conditions
1. **Row-level locking (`FOR UPDATE`):** `assignNearestRiderInTx` locks candidate `riders` rows using `SELECT ... FROM riders WHERE is_available = TRUE ORDER BY r.id ASC FOR UPDATE`.
2. **Deadlock prevention:** Always locking rider rows in ascending `r.id` order guarantees two concurrent transactions never acquire locks in opposite orders.
3. **Serialization:** While Transaction A holds the lock on Rider #1, Transaction B waits on that row lock. Once Transaction A assigns the 2nd order, sets `is_available = FALSE`, and commits, Transaction B resumes, re-evaluates `is_available` and the fresh active count (`2`), and skips Rider #1 cleanly.
4. Tested in `backend/tests/riderLimit.test.js` with **10 simultaneous accepts** (`Promise.all`).

---

## 4. Two-Minute Auto-Cancel Job
**File:** `backend/src/jobs/autoCancel.job.js`  
**Key Functions:** `runAutoCancelTick`, `startAutoCancelJob`

### How it works
1. `startAutoCancelJob()` starts a singleton `setInterval` every 5 seconds (`AUTO_CANCEL_INTERVAL_MS=5000`), guarded by `if (timer) return` and an overlap flag `isRunning`.
2. Inside `db.withTransaction()`, `runAutoCancelTick()` runs:
   ```sql
   SELECT id FROM orders
   WHERE status = 'placed'
     AND created_at < NOW() - ($2 * INTERVAL '1 second')
   FOR UPDATE SKIP LOCKED
   ```
3. **Why `FOR UPDATE SKIP LOCKED` matters:** If an admin clicks **Accept** on Order #42 at the exact moment the 2-minute timer expires, `acceptOrder` holds the row lock on Order #42. `SKIP LOCKED` tells the auto-cancel job to skip Order #42 instead of waiting or crashing—avoiding any clash.
4. Each skipped-free stale order is cancelled via `transitionOrder(client, row.id, 'cancelled')`, and `emitOrderEvent('order:updated', formatted)` pushes the cancellation live to the admin dashboard.

---

## 5. Server-Side 1-Second Rider Movement Simulation
**Files:** `backend/src/jobs/riderSimulation.job.js`, `backend/src/utils/geo.js`  
**Key Functions:** `startRiderSimulationJob`, `runSimulationTick`, `advanceRiderStep`, `flushRiderPositions`, `stepTowards`

### How it works
1. **Single-Process Singleton:** `startRiderSimulationJob()` runs one `setInterval` every 1 second (`SIMULATION_INTERVAL_MS=1000`). The app runs as a single Node instance so only one simulation loop drives rider coordinates.
2. **Restart-Safe:** On server boot, `riderPositionCache` is empty, so `advanceRiderStep` reads the rider's persisted `(lat, lng)` and active orders straight from PostgreSQL and resumes mid-trip seamlessly.
3. **Fault Isolation:** `runSimulationTick()` wraps the overall tick and **each individual rider** in `try/catch`—a transient failure on one rider never halts the rest of the fleet.
4. **Two-Leg Movement & Clamping (`stepTowards`):**
   - Active orders for a rider are ordered so `picked_up` finishes before `rider_assigned`, oldest first.
   - If the current order is `rider_assigned`, the target is `(store_lat, store_lng)`. If `picked_up`, the target is `(customer_lat, customer_lng)`.
   - `stepTowards` moves up to `RIDER_STEP_KM` (`0.25 km`) along the vector toward the target. When `distanceKm <= stepKm`, it **clamps** directly to `(targetLat, targetLng)` and returns `arrived: true` so riders never orbit or overshoot.
5. **Batched DB Persistence + Every-Tick Socket Emission:**
   - Every 1s tick emits `rider:location` via Socket.IO for smooth live map animation.
   - Intermediate DB `UPDATE riders SET lat, lng` writes are batched every `PERSIST_POSITION_EVERY_TICKS` (`2` ticks = 2s) and flushed immediately on arrival, status transition, or graceful shutdown (`stopRiderSimulationJob`).
6. **Arrival Transitions:**
   - Arriving at the store calls `transitionOrder(..., 'picked_up')`.
   - Arriving at the customer calls `transitionOrder(..., 'delivered')`, calls `syncRiderAvailabilityInTx()` to free the rider's slot, and runs `assignWaitingAcceptedOrders()` to pick up queued orders.
