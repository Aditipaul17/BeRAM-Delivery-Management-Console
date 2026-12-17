const db = require('../config/db');
const { haversineDistanceKm } = require('../utils/geo');
const {
  ORDER_STATUSES,
  ACTIVE_RIDER_STATUSES,
  MAX_ACTIVE_ORDERS_PER_RIDER,
  AppError,
  transitionOrder,
} = require('./orderStateMachine');
const { emitOrderEvent, emitRiderUpdated } = require('./socket.service');

const ORDER_FULL_SELECT = `
  SELECT
    o.id,
    o.store_id,
    s.name AS store_name,
    s.lat AS store_lat,
    s.lng AS store_lng,
    o.customer_lat,
    o.customer_lng,
    o.amount::float8 AS amount,
    o.status,
    o.rider_id,
    u.name AS rider_name,
    r.lat AS rider_lat,
    r.lng AS rider_lng,
    o.created_at,
    o.accepted_at,
    o.picked_up_at,
    o.delivered_at,
    o.cancelled_at
  FROM orders o
  JOIN stores s ON s.id = o.store_id
  LEFT JOIN riders r ON r.id = o.rider_id
  LEFT JOIN users u ON u.id = r.user_id
`;

async function getFormattedOrder(client, orderId) {
  const { rows } = await client.query(`${ORDER_FULL_SELECT} WHERE o.id = $1`, [orderId]);
  return rows[0] || null;
}

async function getFormattedRider(client, riderId) {
  const { rows } = await client.query(
    `SELECT
      r.id,
      r.user_id,
      u.name,
      u.email,
      r.lat,
      r.lng,
      r.is_available,
      (
        SELECT COUNT(*)::int
        FROM orders o
        WHERE o.rider_id = r.id
          AND o.status = ANY($2::text[])
      ) AS active_orders_count
    FROM riders r
    JOIN users u ON u.id = r.user_id
    WHERE r.id = $1`,
    [riderId, ACTIVE_RIDER_STATUSES]
  );
  return rows[0] || null;
}

/**
 * Recomputes and persists a rider's `is_available` flag inside the active transaction
 * strictly from their current count of active orders (< 2).
 */
async function syncRiderAvailabilityInTx(client, riderId) {
  if (!riderId) return null;
  const activeRes = await client.query(
    `SELECT id FROM orders
     WHERE rider_id = $1 AND status = ANY($2::text[])`,
    [riderId, ACTIVE_RIDER_STATUSES]
  );
  const activeCount = activeRes.rows.length;
  const isAvailable = activeCount < MAX_ACTIVE_ORDERS_PER_RIDER;
  await client.query('UPDATE riders SET is_available = $1 WHERE id = $2', [
    isAvailable,
    riderId,
  ]);
  return { activeCount, isAvailable };
}

/**
 * Assigns a specific rider to an accepted order inside an open transaction.
 * Locks the rider row FOR UPDATE first so concurrent transactions cannot exceed
 * MAX_ACTIVE_ORDERS_PER_RIDER (2).
 */
async function assignSpecificRiderInTx(client, orderId, riderId) {
  // 1. Lock rider row to serialize concurrent assignments for this rider
  const riderRes = await client.query(
    'SELECT id, user_id, lat, lng, is_available FROM riders WHERE id = $1 FOR UPDATE',
    [riderId]
  );
  if (riderRes.rows.length === 0) {
    throw new AppError('Rider not found', 404, 'RIDER_NOT_FOUND');
  }

  // 2. Count active orders currently held by this rider
  const activeRes = await client.query(
    `SELECT id FROM orders
     WHERE rider_id = $1 AND status = ANY($2::text[])
     FOR UPDATE`,
    [riderId, ACTIVE_RIDER_STATUSES]
  );
  const currentActiveCount = activeRes.rows.length;

  if (currentActiveCount >= MAX_ACTIVE_ORDERS_PER_RIDER) {
    throw new AppError(
      `Rider #${riderId} already holds the maximum of ${MAX_ACTIVE_ORDERS_PER_RIDER} active orders`,
      409,
      'RIDER_LIMIT_REACHED'
    );
  }

  // 3. Transition order strictly through transitionOrder
  await transitionOrder(client, orderId, ORDER_STATUSES.RIDER_ASSIGNED, { riderId });

  // 4. Persist updated availability (< 2 active orders)
  const newActiveCount = currentActiveCount + 1;
  const stillAvailable = newActiveCount < MAX_ACTIVE_ORDERS_PER_RIDER;
  await client.query('UPDATE riders SET is_available = $1 WHERE id = $2', [
    stillAvailable,
    riderId,
  ]);

  return {
    assigned: true,
    orderId,
    riderId,
    activeCount: newActiveCount,
    isAvailable: stillAvailable,
  };
}

/**
 * Finds the nearest eligible rider (< 2 active orders) to the order's store
 * and assigns them inside the caller's DB transaction.
 * Locks all candidate riders in deterministic id order to prevent deadlocks.
 */
async function assignNearestRiderInTx(client, order) {
  const storeRes = await client.query('SELECT id, name, lat, lng FROM stores WHERE id = $1', [
    order.store_id,
  ]);
  if (storeRes.rows.length === 0) {
    throw new AppError('Store not found for order', 404, 'STORE_NOT_FOUND');
  }
  const store = storeRes.rows[0];

  // Lock available riders in deterministic ID order so concurrent transactions serialize cleanly
  const ridersRes = await client.query(
    `SELECT r.id, r.user_id, r.lat, r.lng, r.is_available
     FROM riders r
     WHERE r.is_available = TRUE
     ORDER BY r.id ASC
     FOR UPDATE`
  );

  if (ridersRes.rows.length === 0) {
    return { assigned: false, riderId: null };
  }

  const riderIds = ridersRes.rows.map((r) => r.id);
  const countsRes = await client.query(
    `SELECT rider_id, COUNT(*)::int AS active_count
     FROM orders
     WHERE rider_id = ANY($1::int[])
       AND status = ANY($2::text[])
     GROUP BY rider_id`,
    [riderIds, ACTIVE_RIDER_STATUSES]
  );

  const activeCountByRider = new Map();
  for (const row of countsRes.rows) {
    activeCountByRider.set(row.rider_id, row.active_count);
  }

  const candidates = ridersRes.rows
    .map((rider) => {
      const activeCount = activeCountByRider.get(rider.id) || 0;
      const distanceKm = haversineDistanceKm(rider.lat, rider.lng, store.lat, store.lng);
      return {
        ...rider,
        activeCount,
        distanceKm,
      };
    })
    .filter((rider) => rider.activeCount < MAX_ACTIVE_ORDERS_PER_RIDER);

  if (candidates.length === 0) {
    return { assigned: false, riderId: null };
  }

  // Nearest to the store first; tie-break by fewer active orders, then rider id
  candidates.sort((a, b) => {
    if (Math.abs(a.distanceKm - b.distanceKm) > 1e-6) {
      return a.distanceKm - b.distanceKm;
    }
    if (a.activeCount !== b.activeCount) {
      return a.activeCount - b.activeCount;
    }
    return a.id - b.id;
  });

  const chosen = candidates[0];

  await transitionOrder(client, order.id, ORDER_STATUSES.RIDER_ASSIGNED, {
    riderId: chosen.id,
  });

  const newActiveCount = chosen.activeCount + 1;
  await client.query('UPDATE riders SET is_available = $1 WHERE id = $2', [
    newActiveCount < MAX_ACTIVE_ORDERS_PER_RIDER,
    chosen.id,
  ]);

  return {
    assigned: true,
    riderId: chosen.id,
    distanceKm: Number(chosen.distanceKm.toFixed(3)),
  };
}

/**
 * Retry queue: attempts to assign waiting 'accepted' orders (oldest first)
 * whenever a rider frees up (via delivery or cancellation).
 */
async function assignWaitingAcceptedOrders() {
  const assignments = await db.withTransaction(async (client) => {
    const waitingRes = await client.query(
      `SELECT * FROM orders
       WHERE status = $1 AND rider_id IS NULL
       ORDER BY accepted_at ASC NULLS LAST, created_at ASC, id ASC
       FOR UPDATE SKIP LOCKED`,
      [ORDER_STATUSES.ACCEPTED]
    );

    const results = [];
    for (const order of waitingRes.rows) {
      const outcome = await assignNearestRiderInTx(client, order);
      if (!outcome.assigned) {
        break;
      }
      const formattedOrder = await getFormattedOrder(client, order.id);
      const formattedRider = await getFormattedRider(client, outcome.riderId);
      results.push({ order: formattedOrder, rider: formattedRider });
    }
    return results;
  });

  for (const item of assignments) {
    if (item.order) emitOrderEvent('order:updated', item.order);
    if (item.rider) emitRiderUpdated(item.rider);
  }

  return assignments;
}

module.exports = {
  ORDER_FULL_SELECT,
  getFormattedOrder,
  getFormattedRider,
  syncRiderAvailabilityInTx,
  assignSpecificRiderInTx,
  assignNearestRiderInTx,
  assignWaitingAcceptedOrders,
};
