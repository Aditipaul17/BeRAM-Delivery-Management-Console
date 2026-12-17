const ORDER_STATUSES = Object.freeze({
  PLACED: 'placed',
  ACCEPTED: 'accepted',
  RIDER_ASSIGNED: 'rider_assigned',
  PICKED_UP: 'picked_up',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

const ACTIVE_RIDER_STATUSES = Object.freeze([
  ORDER_STATUSES.RIDER_ASSIGNED,
  ORDER_STATUSES.PICKED_UP,
]);

const CANCELLABLE_STATUSES = Object.freeze([
  ORDER_STATUSES.PLACED,
  ORDER_STATUSES.ACCEPTED,
]);

const MAX_ACTIVE_ORDERS_PER_RIDER = 2;

const ALLOWED_TRANSITIONS = Object.freeze({
  [ORDER_STATUSES.PLACED]: [ORDER_STATUSES.ACCEPTED, ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.ACCEPTED]: [ORDER_STATUSES.RIDER_ASSIGNED, ORDER_STATUSES.CANCELLED],
  [ORDER_STATUSES.RIDER_ASSIGNED]: [ORDER_STATUSES.PICKED_UP],
  [ORDER_STATUSES.PICKED_UP]: [ORDER_STATUSES.DELIVERED],
  [ORDER_STATUSES.DELIVERED]: [],
  [ORDER_STATUSES.CANCELLED]: [],
});

class AppError extends Error {
  constructor(message, statusCode = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function canTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed) return false;
  return allowed.includes(toStatus);
}

function assertTransition(fromStatus, toStatus) {
  if (!Object.values(ORDER_STATUSES).includes(toStatus)) {
    throw new AppError(`Invalid target status: ${toStatus}`, 400, 'INVALID_STATUS');
  }
  if (!canTransition(fromStatus, toStatus)) {
    throw new AppError(
      `Cannot transition order from '${fromStatus}' to '${toStatus}'`,
      400,
      'INVALID_STATUS_TRANSITION'
    );
  }
}

function canCancel(status) {
  return CANCELLABLE_STATUSES.includes(status);
}

function assertCanCancel(status) {
  if (!canCancel(status)) {
    throw new AppError(
      `Order in status '${status}' cannot be cancelled. Cancel is only allowed for placed or accepted orders.`,
      400,
      'CANCEL_NOT_ALLOWED'
    );
  }
}

/**
 * SINGLE SOURCE OF TRUTH for all order status mutations.
 * Every endpoint, background job, and the simulation loop MUST go through `transitionOrder`.
 *
 * Inside the caller's DB transaction:
 *  1. Locks the order row (`FOR UPDATE`).
 *  2. Validates the transition with `assertTransition` (and `assertCanCancel` for cancels).
 *  3. Updates status, relevant lifecycle timestamp, and rider_id when assigning/cancelling.
 */
async function transitionOrder(client, orderId, toStatus, options = {}) {
  const { riderId = undefined } = options;

  const existingRes = await client.query(
    'SELECT * FROM orders WHERE id = $1 FOR UPDATE',
    [orderId]
  );
  if (existingRes.rows.length === 0) {
    throw new AppError('Order not found', 404, 'ORDER_NOT_FOUND');
  }

  const currentOrder = existingRes.rows[0];
  if (toStatus === ORDER_STATUSES.CANCELLED) {
    assertCanCancel(currentOrder.status);
  }
  assertTransition(currentOrder.status, toStatus);

  let nextRiderId = currentOrder.rider_id;
  if (toStatus === ORDER_STATUSES.RIDER_ASSIGNED) {
    if (!riderId) {
      throw new AppError(
        'riderId is required when transitioning to rider_assigned',
        400,
        'RIDER_REQUIRED'
      );
    }
    nextRiderId = riderId;
  } else if (toStatus === ORDER_STATUSES.CANCELLED) {
    nextRiderId = null;
  }

  const timestampColumnMap = {
    [ORDER_STATUSES.ACCEPTED]: 'accepted_at',
    [ORDER_STATUSES.PICKED_UP]: 'picked_up_at',
    [ORDER_STATUSES.DELIVERED]: 'delivered_at',
    [ORDER_STATUSES.CANCELLED]: 'cancelled_at',
  };
  const timestampCol = timestampColumnMap[toStatus];

  let updatedRes;
  if (timestampCol) {
    updatedRes = await client.query(
      `UPDATE orders
       SET status = $1, rider_id = $2, ${timestampCol} = NOW()
       WHERE id = $3
       RETURNING *`,
      [toStatus, nextRiderId, orderId]
    );
  } else {
    updatedRes = await client.query(
      `UPDATE orders
       SET status = $1, rider_id = $2
       WHERE id = $3
       RETURNING *`,
      [toStatus, nextRiderId, orderId]
    );
  }

  return {
    order: updatedRes.rows[0],
    previousStatus: currentOrder.status,
    previousRiderId: currentOrder.rider_id,
  };
}

module.exports = {
  ORDER_STATUSES,
  ACTIVE_RIDER_STATUSES,
  CANCELLABLE_STATUSES,
  MAX_ACTIVE_ORDERS_PER_RIDER,
  ALLOWED_TRANSITIONS,
  AppError,
  canTransition,
  assertTransition,
  canCancel,
  assertCanCancel,
  transitionOrder,
};
