const db = require('../config/db');
const {
  ORDER_STATUSES,
  AppError,
  assertTransition,
  assertCanCancel,
} = require('./orderStateMachine');
const {
  ORDER_FULL_SELECT,
  getFormattedOrder,
  getFormattedRider,
  assignNearestRiderInTx,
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

async function listOrders({ status, riderId, search, activeOnly } = {}) {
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
  const { rows } = await db.query(
    `${ORDER_FULL_SELECT} ${whereClause} ORDER BY o.created_at DESC, o.id DESC`,
    params
  );
  return rows;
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

  if (user.role === 'RIDER' && order.rider_id !== user.riderId) {
    throw new AppError('You can only view your own assigned orders', 403, 'FORBIDDEN');
  }

  return order;
}

async function acceptOrder(orderId) {
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('Invalid order ID', 400, 'VALIDATION_ERROR');
  }

  const result = await db.withTransaction(async (client) => {
    const existingRes = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (existingRes.rows.length === 0) {
      throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
    }

    const existing = existingRes.rows[0];
    assertTransition(existing.status, ORDER_STATUSES.ACCEPTED);

    const acceptedRes = await client.query(
      `UPDATE orders
       SET status = $1, accepted_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [ORDER_STATUSES.ACCEPTED, id]
    );
    const acceptedOrder = acceptedRes.rows[0];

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

  const cancelledOrder = await db.withTransaction(async (client) => {
    const existingRes = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (existingRes.rows.length === 0) {
      throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
    }

    const existing = existingRes.rows[0];
    assertCanCancel(existing.status);
    assertTransition(existing.status, ORDER_STATUSES.CANCELLED);

    await client.query(
      `UPDATE orders
       SET status = $1, cancelled_at = NOW()
       WHERE id = $2`,
      [ORDER_STATUSES.CANCELLED, id]
    );

    return getFormattedOrder(client, id);
  });

  emitOrderEvent('order:updated', cancelledOrder);
  return cancelledOrder;
}

module.exports = {
  validateOrderInput,
  createOrder,
  listOrders,
  getOrderById,
  acceptOrder,
  cancelOrder,
};
