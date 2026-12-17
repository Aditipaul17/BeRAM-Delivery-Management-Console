const {
  ORDER_STATUSES,
  ALLOWED_TRANSITIONS,
  AppError,
  canTransition,
  assertTransition,
  canCancel,
  assertCanCancel,
  transitionOrder,
} = require('../src/services/orderStateMachine');
const { validateOrderInput } = require('../src/services/order.service');

describe('Phase 3: Order Status State Machine (Exhaustive)', () => {
  const allStatuses = Object.values(ORDER_STATUSES);

  test('verifies every (from, to) pair in the 6x6 status matrix', () => {
    for (const fromStatus of allStatuses) {
      const expectedAllowed = ALLOWED_TRANSITIONS[fromStatus];
      for (const toStatus of allStatuses) {
        const shouldAllow = expectedAllowed.includes(toStatus);
        expect(canTransition(fromStatus, toStatus)).toBe(shouldAllow);

        if (shouldAllow) {
          expect(() => assertTransition(fromStatus, toStatus)).not.toThrow();
        } else {
          expect(() => assertTransition(fromStatus, toStatus)).toThrow(AppError);
        }
      }
    }
  });

  test('allows cancel ONLY from placed or accepted', () => {
    expect(canCancel(ORDER_STATUSES.PLACED)).toBe(true);
    expect(canCancel(ORDER_STATUSES.ACCEPTED)).toBe(true);

    expect(canCancel(ORDER_STATUSES.RIDER_ASSIGNED)).toBe(false);
    expect(canCancel(ORDER_STATUSES.PICKED_UP)).toBe(false);
    expect(canCancel(ORDER_STATUSES.DELIVERED)).toBe(false);
    expect(canCancel(ORDER_STATUSES.CANCELLED)).toBe(false);

    expect(() => assertCanCancel(ORDER_STATUSES.RIDER_ASSIGNED)).toThrow(AppError);
    expect(() => assertCanCancel(ORDER_STATUSES.PICKED_UP)).toThrow(AppError);
    expect(() => assertCanCancel(ORDER_STATUSES.DELIVERED)).toThrow(AppError);
  });

  test('rejects unknown status strings', () => {
    expect(() => assertTransition(ORDER_STATUSES.PLACED, 'completed')).toThrow(AppError);
  });

  test('transitionOrder locks order row, validates transition, and writes timestamps', async () => {
    const orderRow = { id: 42, status: 'placed', rider_id: null };
    const queries = [];
    const mockClient = {
      async query(sql, params) {
        queries.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        if (sql.includes('SELECT * FROM orders WHERE id = $1 FOR UPDATE')) {
          return { rows: [{ ...orderRow }] };
        }
        if (sql.includes('UPDATE orders')) {
          orderRow.status = params[0];
          orderRow.rider_id = params[1];
          return { rows: [{ ...orderRow }] };
        }
        return { rows: [] };
      },
    };

    // Valid transition placed -> accepted
    const accepted = await transitionOrder(mockClient, 42, ORDER_STATUSES.ACCEPTED);
    expect(accepted.order.status).toBe('accepted');
    expect(queries[0].sql).toContain('FOR UPDATE');
    expect(queries[1].sql).toContain('accepted_at = NOW()');

    // Invalid skip accepted -> delivered must reject
    await expect(
      transitionOrder(mockClient, 42, ORDER_STATUSES.DELIVERED)
    ).rejects.toThrow(AppError);

    // Valid accepted -> rider_assigned requires riderId
    await expect(
      transitionOrder(mockClient, 42, ORDER_STATUSES.RIDER_ASSIGNED)
    ).rejects.toThrow(AppError);

    const assigned = await transitionOrder(mockClient, 42, ORDER_STATUSES.RIDER_ASSIGNED, {
      riderId: 7,
    });
    expect(assigned.order.status).toBe('rider_assigned');
    expect(assigned.order.rider_id).toBe(7);

    // Cancelling after rider_assigned must reject
    await expect(
      transitionOrder(mockClient, 42, ORDER_STATUSES.CANCELLED)
    ).rejects.toThrow(AppError);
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
