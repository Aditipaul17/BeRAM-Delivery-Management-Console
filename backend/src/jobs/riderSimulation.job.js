const db = require('../config/db');
const config = require('../config/env');
const { stepTowards } = require('../utils/geo');
const {
  ORDER_STATUSES,
  ACTIVE_RIDER_STATUSES,
  MAX_ACTIVE_ORDERS_PER_RIDER,
  assertTransition,
} = require('../services/orderStateMachine');
const {
  getFormattedOrder,
  getFormattedRider,
  assignWaitingAcceptedOrders,
} = require('../services/assignment.service');
const {
  emitOrderEvent,
  emitRiderPosition,
  emitRiderUpdated,
} = require('../services/socket.service');

let timer = null;
let isTickRunning = false;

async function advanceRiderStep(riderId) {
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
    const rider = riderRes.rows[0];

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

    if (ordersRes.rows.length === 0) return;

    const currentOrder = ordersRes.rows[0];
    const targetLat =
      currentOrder.status === ORDER_STATUSES.RIDER_ASSIGNED
        ? currentOrder.store_lat
        : currentOrder.customer_lat;
    const targetLng =
      currentOrder.status === ORDER_STATUSES.RIDER_ASSIGNED
        ? currentOrder.store_lng
        : currentOrder.customer_lng;

    const step = stepTowards(rider.lat, rider.lng, targetLat, targetLng, config.riderStepKm);

    await client.query('UPDATE riders SET lat = $1, lng = $2 WHERE id = $3', [
      step.lat,
      step.lng,
      riderId,
    ]);

    let activeCount = ordersRes.rows.length;
    let isAvailable = rider.is_available;

    if (step.arrived) {
      if (currentOrder.status === ORDER_STATUSES.RIDER_ASSIGNED) {
        assertTransition(currentOrder.status, ORDER_STATUSES.PICKED_UP);
        await client.query(
          `UPDATE orders SET status = $1, picked_up_at = NOW() WHERE id = $2`,
          [ORDER_STATUSES.PICKED_UP, currentOrder.id]
        );
      } else if (currentOrder.status === ORDER_STATUSES.PICKED_UP) {
        assertTransition(currentOrder.status, ORDER_STATUSES.DELIVERED);
        await client.query(
          `UPDATE orders SET status = $1, delivered_at = NOW() WHERE id = $2`,
          [ORDER_STATUSES.DELIVERED, currentOrder.id]
        );
        activeCount = Math.max(0, ordersRes.rows.length - 1);
        isAvailable = activeCount < MAX_ACTIVE_ORDERS_PER_RIDER;
        await client.query('UPDATE riders SET is_available = $1 WHERE id = $2', [
          isAvailable,
          riderId,
        ]);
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
    const { rows } = await db.query(
      `SELECT DISTINCT rider_id
       FROM orders
       WHERE rider_id IS NOT NULL AND status = ANY($1::text[])`,
      [ACTIVE_RIDER_STATUSES]
    );

    for (const row of rows) {
      await advanceRiderStep(row.rider_id);
    }
  } catch (err) {
    console.error('[riderSimulationJob] Simulation tick error:', err.message);
  } finally {
    isTickRunning = false;
  }
}

function startRiderSimulationJob() {
  if (timer) return;
  timer = setInterval(runSimulationTick, config.simulationIntervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

function stopRiderSimulationJob() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = {
  advanceRiderStep,
  runSimulationTick,
  startRiderSimulationJob,
  stopRiderSimulationJob,
};
