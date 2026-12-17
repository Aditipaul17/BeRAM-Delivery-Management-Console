const {
  ORDER_STATUSES,
  AppError,
  canTransition,
  assertTransition,
  canCancel,
  assertCanCancel,
} = require('../src/services/orderStateMachine');
const { validateOrderInput } = require('../src/services/order.service');

describe('Order Status State Machine', () => {
  test('allows the strict forward progression', () => {
    expect(canTransition(ORDER_STATUSES.PLACED, ORDER_STATUSES.ACCEPTED)).toBe(true);
    expect(canTransition(ORDER_STATUSES.ACCEPTED, ORDER_STATUSES.RIDER_ASSIGNED)).toBe(true);
    expect(canTransition(ORDER_STATUSES.RIDER_ASSIGNED, ORDER_STATUSES.PICKED_UP)).toBe(true);
    expect(canTransition(ORDER_STATUSES.PICKED_UP, ORDER_STATUSES.DELIVERED)).toBe(true);
  });

  test('allows cancel ONLY from placed or accepted', () => {
    expect(canCancel(ORDER_STATUSES.PLACED)).toBe(true);
    expect(canCancel(ORDER_STATUSES.ACCEPTED)).toBe(true);
    expect(canTransition(ORDER_STATUSES.PLACED, ORDER_STATUSES.CANCELLED)).toBe(true);
    expect(canTransition(ORDER_STATUSES.ACCEPTED, ORDER_STATUSES.CANCELLED)).toBe(true);

    expect(canCancel(ORDER_STATUSES.RIDER_ASSIGNED)).toBe(false);
    expect(canCancel(ORDER_STATUSES.PICKED_UP)).toBe(false);
    expect(canCancel(ORDER_STATUSES.DELIVERED)).toBe(false);
    expect(canCancel(ORDER_STATUSES.CANCELLED)).toBe(false);

    expect(() => assertCanCancel(ORDER_STATUSES.RIDER_ASSIGNED)).toThrow(AppError);
    expect(() => assertCanCancel(ORDER_STATUSES.PICKED_UP)).toThrow(AppError);
    expect(() => assertCanCancel(ORDER_STATUSES.DELIVERED)).toThrow(AppError);
  });

  test('forbids skipping steps', () => {
    expect(() => assertTransition(ORDER_STATUSES.PLACED, ORDER_STATUSES.RIDER_ASSIGNED)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.PLACED, ORDER_STATUSES.PICKED_UP)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.PLACED, ORDER_STATUSES.DELIVERED)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.ACCEPTED, ORDER_STATUSES.PICKED_UP)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.RIDER_ASSIGNED, ORDER_STATUSES.DELIVERED)).toThrow(
      AppError
    );
  });

  test('forbids going backwards or leaving terminal states', () => {
    expect(() => assertTransition(ORDER_STATUSES.ACCEPTED, ORDER_STATUSES.PLACED)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.RIDER_ASSIGNED, ORDER_STATUSES.ACCEPTED)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.PICKED_UP, ORDER_STATUSES.RIDER_ASSIGNED)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.DELIVERED, ORDER_STATUSES.PICKED_UP)).toThrow(
      AppError
    );
    expect(() => assertTransition(ORDER_STATUSES.CANCELLED, ORDER_STATUSES.PLACED)).toThrow(
      AppError
    );
  });

  test('rejects unknown status strings', () => {
    expect(() => assertTransition(ORDER_STATUSES.PLACED, 'completed')).toThrow(AppError);
  });
});

describe('Order Input Validation', () => {
  test('accepts valid store_id, coordinates, and amount', () => {
    const parsed = validateOrderInput({
      store_id: 2,
      customer_lat: 21.1458,
      customer_lng: 79.0882,
      amount: 349.5,
    });
    expect(parsed).toEqual({
      storeId: 2,
      customerLat: 21.1458,
      customerLng: 79.0882,
      amount: 349.5,
    });
  });

  test('rejects out-of-range latitude/longitude, non-positive amount, and bad store_id', () => {
    expect(() =>
      validateOrderInput({ store_id: 0, customer_lat: 21, customer_lng: 79, amount: 100 })
    ).toThrow(AppError);
    expect(() =>
      validateOrderInput({ store_id: 1, customer_lat: 91, customer_lng: 79, amount: 100 })
    ).toThrow(AppError);
    expect(() =>
      validateOrderInput({ store_id: 1, customer_lat: -91, customer_lng: 79, amount: 100 })
    ).toThrow(AppError);
    expect(() =>
      validateOrderInput({ store_id: 1, customer_lat: 21, customer_lng: 181, amount: 100 })
    ).toThrow(AppError);
    expect(() =>
      validateOrderInput({ store_id: 1, customer_lat: 21, customer_lng: -181, amount: 100 })
    ).toThrow(AppError);
    expect(() =>
      validateOrderInput({ store_id: 1, customer_lat: 21, customer_lng: 79, amount: 0 })
    ).toThrow(AppError);
    expect(() =>
      validateOrderInput({ store_id: 1, customer_lat: 21, customer_lng: 79, amount: -50 })
    ).toThrow(AppError);
  });
});
