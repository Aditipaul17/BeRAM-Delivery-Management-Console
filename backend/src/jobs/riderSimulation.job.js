const db = require('../config/db');
const config = require('../config/env');
const { stepTowards } = require('../utils/geo');
const {
  ORDER_STATUSES,
  ACTIVE_RIDER_STATUSES,
  transitionOrder,
} = require('../services/orderStateMachine');
const {
  getFormattedOrder,
  getFormattedRider,
  syncRiderAvailabilityInTx,
  assignWaitingAcceptedOrders,
} = require('../services/assignment.service');
const {
  emitOrderEvent,
  emitRiderPosition,
  emitRiderUpdated,
} = require('../services/socket.service');

/**
 * NOTE ON DEPLOYMENT TOPOLOGY:
 * This simulation loop runs in-process and must run on a SINGLE Node.js instance
 * (do not horizontally scale multiple web replicas without moving the simulation
 * to a dedicated worker + Redis pub/sub).
 */
let timer = null;
let isTickRunning = false;
let tickCounter = 0;

// In-memory position buffer so positions emit every 1s tick while DB writes batch every 2-3s
const riderPositionCache = new Map();

function resetSimulationState() {
  riderPositionCache.clear();
  tickCounter = 0;
}

/**
 * Flushes all buffered dirty rider positions to PostgreSQL in a single transaction.
 */
async function flushRiderPositions() {
  const dirtyEntries = [];
  for (const [riderId, entry] of riderPositionCache.entries()) {
    if (entry.dirty) {
      dirtyEntries.push({ riderId, lat: entry.lat, lng: entry.lng });
    }
  }
  if (dirtyEntries.length === 0) return 0;

  await db.withTransaction(async (client) => {
    for (const item of dirtyEntries) {
      await client.query('UPDATE riders SET lat = $1, lng = $2 WHERE id = $3', [
        item.lat,
        item.lng,
        item.riderId,
      ]);
      const cached = riderPositionCache.get(item.riderId);
      if (cached && cached.lat === item.lat && cached.lng === item.lng) {
        cached.dirty = false;
      }
    }
  });

  return dirtyEntries.length;
}

/**
 * Advances a single rider one step toward their current active order's target:
 *  - `rider_assigned` -> target is the pickup store
 *  - `picked_up`      -> target is the customer drop-off
 *
 * Clamps the final step so the rider snaps exactly to the target without overshooting.
 * All status transitions go through `transitionOrder`.
 */
async function advanceRiderStep(riderId, { persistPosition = true } = {}) {
  let deliveredAny = false;
  let updatedOrder = null;
  let updatedRider = null;
  let movedPayload = null;

  await db.withTransaction(async (client) => {
    const riderRes = await client.query(
      'SELECT id, user_id, lat, lng, is_available FROM riders WHERE id = $1 FOR UPDATE',
      [riderId]
    );
    if (riderRes.rows.length === 0) return;
    const dbRider = riderRes.rows[0];

    const ordersRes = await client.query(
      `SELECT o.id, o.status, o.customer_lat, o.customer_lng, s.lat AS store_lat, s.lng AS store_lng
       FROM orders o
       JOIN stores s ON s.id = o.store_id
       WHERE o.rider_id = $1 AND o.status = ANY($2::text[])
       ORDER BY
         CASE WHEN o.status = 'picked_up' THEN 0 ELSE 1 END,
         o.accepted_at ASC NULLS LAST,
         o.created_at ASC,
         o.id ASC
       FOR UPDATE OF o`,
      [riderId, ACTIVE_RIDER_STATUSES]
    );

    if (ordersRes.rows.length === 0) {
      riderPositionCache.delete(riderId);
      return;
    }

    // Use buffered coordinate if present (for smooth 1s steps between batched DB writes),
    // otherwise resume directly from DB coordinates (restart-safe on server boot).
    const cached = riderPositionCache.get(riderId);
    const startLat = cached ? cached.lat : dbRider.lat;
    const startLng = cached ? cached.lng : dbRider.lng;

    const currentOrder = ordersRes.rows[0];
    const targetLat =
      currentOrder.status === ORDER_STATUSES.RIDER_ASSIGNED
        ? currentOrder.store_lat
        : currentOrder.customer_lat;
    const targetLng =
      currentOrder.status === ORDER_STATUSES.RIDER_ASSIGNED
        ? currentOrder.store_lng
        : currentOrder.customer_lng;

    const step = stepTowards(startLat, startLng, targetLat, targetLng, config.riderStepKm);

    let activeCount = ordersRes.rows.length;
    let isAvailable = dbRider.is_available;

    // Persist immediately on arrival/transition or when batch flush is requested
    if (step.arrived || persistPosition) {
      await client.query('UPDATE riders SET lat = $1, lng = $2 WHERE id = $3', [
        step.lat,
        step.lng,
        riderId,
      ]);
      riderPositionCache.set(riderId, { lat: step.lat, lng: step.lng, dirty: false });
    } else {
      riderPositionCache.set(riderId, { lat: step.lat, lng: step.lng, dirty: true });
    }

    if (step.arrived) {
      if (currentOrder.status === ORDER_STATUSES.RIDER_ASSIGNED) {
        await transitionOrder(client, currentOrder.id, ORDER_STATUSES.PICKED_UP);
      } else if (currentOrder.status === ORDER_STATUSES.PICKED_UP) {
        await transitionOrder(client, currentOrder.id, ORDER_STATUSES.DELIVERED);
        const availability = await syncRiderAvailabilityInTx(client, riderId);
        activeCount = availability.activeCount;
        isAvailable = availability.isAvailable;
        deliveredAny = true;
      }

      updatedOrder = await getFormattedOrder(client, currentOrder.id);
      updatedRider = await getFormattedRider(client, riderId);
    }

    movedPayload = {
      id: riderId,
      lat: step.lat,
      lng: step.lng,
      is_available: isAvailable,
      active_orders_count: activeCount,
      target_order_id: currentOrder.id,
    };
  });

  if (movedPayload) {
    emitRiderPosition(movedPayload);
  }
  if (updatedOrder) {
    emitOrderEvent('order:updated', updatedOrder);
  }
  if (updatedRider) {
    emitRiderUpdated(updatedRider);
  }
  if (deliveredAny) {
    await assignWaitingAcceptedOrders();
  }
}

async function runSimulationTick() {
  if (isTickRunning) return;
  isTickRunning = true;

  try {
    tickCounter += 1;
    const shouldPersistBatch = tickCounter % config.persistPositionEveryTicks === 0;

    const { rows } = await db.query(
      `SELECT DISTINCT rider_id
       FROM orders
       WHERE rider_id IS NOT NULL AND status = ANY($1::text[])
       ORDER BY rider_id ASC`,
      [ACTIVE_RIDER_STATUSES]
    );

    // Isolate each rider inside its own try/catch so one failure never halts the fleet loop
    for (const row of rows) {
      try {
        await advanceRiderStep(row.rider_id, { persistPosition: shouldPersistBatch });
      } catch (riderErr) {
        console.error(
          `[riderSimulationJob] Failed advancing rider #${row.rider_id}:`,
          riderErr.message
        );
      }
    }

    if (shouldPersistBatch) {
      await flushRiderPositions();
    }
  } catch (err) {
    console.error('[riderSimulationJob] Simulation tick error:', err.message);
  } finally {
    isTickRunning = false;
  }
}

function startRiderSimulationJob() {
  // Singleton guard: ensure only one simulation loop runs per process
  if (timer) return;
  timer = setInterval(runSimulationTick, config.simulationIntervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

async function stopRiderSimulationJob() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  try {
    await flushRiderPositions();
  } catch (err) {
    console.error('[riderSimulationJob] Failed flushing positions on stop:', err.message);
  }
}

module.exports = {
  advanceRiderStep,
  flushRiderPositions,
  resetSimulationState,
  runSimulationTick,
  startRiderSimulationJob,
  stopRiderSimulationJob,
};
