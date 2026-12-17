const db = require('../config/db');
const { assertOrderOwnership } = require('../middleware/auth');
const {
  ORDER_STATUSES,
  AppError,
  transitionOrder,
} = require('./orderStateMachine');
const {
  ORDER_FULL_SELECT,
  getFormattedOrder,
  getFormattedRider,
  syncRiderAvailabilityInTx,
  assignNearestRiderInTx,
  assignWaitingAcceptedOrders,
} = require('./assignment.service');
const { emitOrderEvent, emitRiderUpdated } = require('./socket.service');

function validateOrderInput(body) {
  const { store_id, customer_lat, customer_lng, amount } = body || {};

  const parsedStoreId = Number(store_id);
  if (!Number.isInteger(parsedStoreId) || parsedStoreId <= 0) {
    throw new AppError('store_id must be a positive integer', 400, 'VALIDATION_ERROR');
  }

  const parsedLat = Number(customer_lat);
  if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
    throw new AppError('customer_lat must be a number between -90 and 90', 400, 'VALIDATION_ERROR');
  }

  const parsedLng = Number(customer_lng);
  if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
    throw new AppError('customer_lng must be a number between -180 and 180', 400, 'VALIDATION_ERROR');
  }

  const parsedAmount = Number(amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    throw new AppError('amount must be a number greater than 0', 400, 'VALIDATION_ERROR');
  }

  return {
    storeId: parsedStoreId,
    customerLat: parsedLat,
    customerLng: parsedLng,
    amount: Number(parsedAmount.toFixed(2)),
  };
}

async function createOrder(input) {
  const { storeId, customerLat, customerLng, amount } = validateOrderInput(input);

  const storeRes = await db.query('SELECT id FROM stores WHERE id = $1', [storeId]);
  if (storeRes.rows.length === 0) {
    throw new AppError(`Store #${storeId} does not exist`, 400, 'INVALID_STORE');
  }

  const insertRes = await db.query(
    `INSERT INTO orders (store_id, customer_lat, customer_lng, amount, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [storeId, customerLat, customerLng, amount, ORDER_STATUSES.PLACED]
  );

  const formatted = await getFormattedOrder(db, insertRes.rows[0].id);
  emitOrderEvent('order:created', formatted);
  return formatted;
}

async function listOrders({ status, riderId, search, activeOnly, page = 1, limit = 50 } = {}) {
  const conditions = [];
  const params = [];

  if (status) {
    params.push(status);
    conditions.push(`o.status = $${params.length}`);
  }

  if (activeOnly === 'true' || activeOnly === true) {
    conditions.push(`o.status IN ('placed', 'accepted', 'rider_assigned', 'picked_up')`);
  } else if (activeOnly === 'false' || activeOnly === false) {
    conditions.push(`o.status IN ('delivered', 'cancelled')`);
  }

  if (riderId !== undefined && riderId !== null) {
    params.push(Number(riderId));
    conditions.push(`o.rider_id = $${params.length}`);
  }

  if (search && String(search).trim() !== '') {
    params.push(`%${String(search).trim()}%`);
    const idx = params.length;
    conditions.push(
      `(CAST(o.id AS TEXT) ILIKE $${idx} OR s.name ILIKE $${idx} OR COALESCE(u.name, '') ILIKE $${idx})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(250, Math.max(1, Number(limit) || 50));
  const offset = (safePage - 1) * safeLimit;

  const countRes = await db.query(
    `SELECT COUNT(*)::int AS total
     FROM orders o
     JOIN stores s ON s.id = o.store_id
     LEFT JOIN riders r ON r.id = o.rider_id
     LEFT JOIN users u ON u.id = r.user_id
     ${whereClause}`,
    params
  );
  const total = countRes.rows[0]?.total || 0;

  const listParams = [...params, safeLimit, offset];
  const { rows } = await db.query(
    `${ORDER_FULL_SELECT} ${whereClause}
     ORDER BY o.created_at DESC, o.id DESC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  return {
    orders: rows,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function getOrderById(orderId, user) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid order ID', 400, 'VALIDATION_ERROR');
  }

  const order = await getFormattedOrder(db, id);
  if (!order) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }

  assertOrderOwnership(order, user);
  return order;
}

async function acceptOrder(orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid order ID', 400, 'VALIDATION_ERROR');
  }

  const result = await db.withTransaction(async (client) => {
    const { order: acceptedOrder } = await transitionOrder(
      client,
      id,
      ORDER_STATUSES.ACCEPTED
    );

    const assignment = await assignNearestRiderInTx(client, acceptedOrder);
    const formattedOrder = await getFormattedOrder(client, id);
    const formattedRider = assignment.assigned
      ? await getFormattedRider(client, assignment.riderId)
      : null;

    return { order: formattedOrder, rider: formattedRider, assignment };
  });

  emitOrderEvent('order:updated', result.order);
  if (result.rider) {
    emitRiderUpdated(result.rider);
  }

  return result.order;
}

async function cancelOrder(orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid order ID', 400, 'VALIDATION_ERROR');
  }

  const result = await db.withTransaction(async (client) => {
    const { previousRiderId } = await transitionOrder(
      client,
      id,
      ORDER_STATUSES.CANCELLED
    );

    let freedRider = null;
    if (previousRiderId) {
      await syncRiderAvailabilityInTx(client, previousRiderId);
      freedRider = await getFormattedRider(client, previousRiderId);
    }

    const formattedOrder = await getFormattedOrder(client, id);
    return { order: formattedOrder, freedRider };
  });

  emitOrderEvent('order:updated', result.order);
  if (result.freedRider) {
    emitRiderUpdated(result.freedRider);
    await assignWaitingAcceptedOrders();
  }

  return result.order;
}

module.exports = {
  validateOrderInput,
  createOrder,
  listOrders,
  getOrderById,
  acceptOrder,
  cancelOrder,
};
