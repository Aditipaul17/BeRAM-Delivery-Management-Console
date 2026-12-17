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
  constructor(message, statusCode = 400, code = 'BAD_REQUEST') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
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
};
