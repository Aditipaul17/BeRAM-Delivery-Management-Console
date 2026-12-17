const {
  assignSpecificRiderInTx,
  assignNearestRiderInTx,
} = require('../src/services/assignment.service');
const {
  AppError,
  MAX_ACTIVE_ORDERS_PER_RIDER,
  ORDER_STATUSES,
  transitionOrder,
} = require('../src/services/orderStateMachine');

/**
 * In-memory transactional DB mock implementing PostgreSQL row-level mutexes
 * (`FOR UPDATE`) so concurrent `Promise.all` transactions serialize accurately.
 */
function createTransactionalMockDb({ stores, riders, orders }) {
  const lockedRiderIds = new Set();
  const lockedOrderIds = new Set();
  const waitQueue = [];

  async function acquireLock(lockSet, id) {
    while (lockSet.has(id)) {
      await new Promise((resolve) => waitQueue.push(resolve));
    }
    lockSet.add(id);
  }

  function releaseLocks(heldRiders, heldOrders) {
    for (const rId of heldRiders) lockedRiderIds.delete(rId);
    for (const oId of heldOrders) lockedOrderIds.delete(oId);
    const resolvers = waitQueue.splice(0, waitQueue.length);
    resolvers.forEach((fn) => fn());
  }

  async function runInTx(fn) {
    const heldRiders = new Set();
    const heldOrders = new Set();

    const client = {
      async query(sql, params = []) {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        if (normalized.startsWith('SELECT id, user_id, lat, lng, is_available FROM riders WHERE id = $1 FOR UPDATE')) {
          const riderId = params[0];
          if (!heldRiders.has(riderId)) {
            await acquireLock(lockedRiderIds, riderId);
            heldRiders.add(riderId);
          }
          return { rows: riders.filter((r) => r.id === riderId).map((r) => ({ ...r })) };
        }

        if (normalized.startsWith('SELECT r.id, r.user_id, r.lat, r.lng, r.is_available FROM riders r WHERE r.is_available = TRUE')) {
          const available = riders.filter((r) => r.is_available).sort((a, b) => a.id - b.id);
          for (const r of available) {
            if (!heldRiders.has(r.id)) {
              await acquireLock(lockedRiderIds, r.id);
              heldRiders.add(r.id);
            }
          }
          const freshAvailable = riders
            .filter((r) => r.is_available)
            .sort((a, b) => a.id - b.id)
            .map((r) => ({ ...r }));
          return { rows: freshAvailable };
        }

        if (normalized.startsWith('SELECT id FROM orders WHERE rider_id = $1 AND status = ANY')) {
          const [riderId, statuses] = params;
          return {
            rows: orders
              .filter((o) => o.rider_id === riderId && statuses.includes(o.status))
              .map((o) => ({ id: o.id })),
          };
        }

        if (normalized.startsWith('SELECT rider_id, COUNT(*)::int AS active_count FROM orders')) {
          const [riderIds, statuses] = params;
          const counts = new Map();
          for (const o of orders) {
            if (riderIds.includes(o.rider_id) && statuses.includes(o.status)) {
              counts.set(o.rider_id, (counts.get(o.rider_id) || 0) + 1);
            }
          }
          return {
            rows: Array.from(counts.entries()).map(([rider_id, active_count]) => ({
              rider_id,
              active_count,
            })),
          };
        }

        if (normalized.startsWith('SELECT * FROM orders WHERE id = $1 FOR UPDATE')) {
          const orderId = params[0];
          if (!heldOrders.has(orderId)) {
            await acquireLock(lockedOrderIds, orderId);
            heldOrders.add(orderId);
          }
          return { rows: orders.filter((o) => o.id === orderId).map((o) => ({ ...o })) };
        }

        if (normalized.startsWith('SELECT id, name, lat, lng FROM stores WHERE id = $1')) {
          const storeId = params[0];
          return { rows: stores.filter((s) => s.id === storeId).map((s) => ({ ...s })) };
        }

        if (normalized.startsWith('UPDATE orders SET status = $1, rider_id = $2')) {
          const [status, riderId, orderId] = params;
          const target = orders.find((o) => o.id === orderId);
          if (target) {
            target.status = status;
            target.rider_id = riderId;
          }
          return { rows: target ? [{ ...target }] : [] };
        }

        if (normalized.startsWith('UPDATE riders SET is_available = $1 WHERE id = $2')) {
          const [isAvailable, riderId] = params;
          const target = riders.find((r) => r.id === riderId);
          if (target) target.is_available = isAvailable;
          return { rows: [] };
        }

        throw new Error(`Unhandled mock SQL: ${normalized}`);
      },
    };

    try {
      return await fn(client);
    } finally {
      releaseLocks(heldRiders, heldOrders);
    }
  }

  return { runInTx };
}

describe('Phase 3: Rider 2-Order Limit, Nearest Auto-Assign & 10-Accept Concurrency', () => {
  test('enforces max 2 active orders per rider sequentially and marks rider unavailable at 2', async () => {
    const stores = [{ id: 1, name: 'Sitabuldi Hub', lat: 21.1458, lng: 79.0882 }];
    const riders = [{ id: 1, user_id: 2, lat: 21.146, lng: 79.088, is_available: true }];
    const orders = [
      { id: 101, store_id: 1, status: 'accepted', rider_id: null },
      { id: 102, store_id: 1, status: 'accepted', rider_id: null },
      { id: 103, store_id: 1, status: 'accepted', rider_id: null },
    ];

    const mockDb = createTransactionalMockDb({ stores, riders, orders });

    const first = await mockDb.runInTx((c) => assignSpecificRiderInTx(c, 101, 1));
    expect(first.activeCount).toBe(1);
    expect(first.isAvailable).toBe(true);

    const second = await mockDb.runInTx((c) => assignSpecificRiderInTx(c, 102, 1));
    expect(second.activeCount).toBe(MAX_ACTIVE_ORDERS_PER_RIDER);
    expect(second.isAvailable).toBe(false);

    await expect(
      mockDb.runInTx((c) => assignSpecificRiderInTx(c, 103, 1))
    ).rejects.toThrow(AppError);

    expect(orders[2].status).toBe('accepted');
    expect(orders[2].rider_id).toBeNull();
  });

  test('concurrency: 10 simultaneous accepts against 1 rider never exceed 2 active orders', async () => {
    const stores = [{ id: 1, name: 'Sitabuldi Hub', lat: 21.1458, lng: 79.0882 }];
    const riders = [{ id: 1, user_id: 2, lat: 21.146, lng: 79.088, is_available: true }];
    const orders = Array.from({ length: 10 }, (_, idx) => ({
      id: idx + 1,
      store_id: 1,
      status: 'placed',
      rider_id: null,
    }));

    const mockDb = createTransactionalMockDb({ stores, riders, orders });

    const results = await Promise.all(
      orders.map((order) =>
        mockDb.runInTx(async (client) => {
          const { order: accepted } = await transitionOrder(
            client,
            order.id,
            ORDER_STATUSES.ACCEPTED
          );
          return assignNearestRiderInTx(client, accepted);
        })
      )
    );

    const assigned = results.filter((r) => r.assigned);
    const queued = results.filter((r) => !r.assigned);

    expect(assigned).toHaveLength(2);
    expect(queued).toHaveLength(8);
    expect(riders[0].is_available).toBe(false);
    expect(orders.filter((o) => o.rider_id === 1 && o.status === 'rider_assigned')).toHaveLength(2);
    expect(orders.filter((o) => o.status === 'accepted' && o.rider_id === null)).toHaveLength(8);
  });

  test('concurrency: 10 simultaneous accepts across 3 riders cap every rider at 2 orders (6 assigned, 4 waiting)', async () => {
    const stores = [{ id: 1, name: 'Sitabuldi Hub', lat: 21.1458, lng: 79.0882 }];
    const riders = [
      { id: 1, user_id: 10, lat: 21.146, lng: 79.088, is_available: true },
      { id: 2, user_id: 11, lat: 21.149, lng: 79.089, is_available: true },
      { id: 3, user_id: 12, lat: 21.155, lng: 79.091, is_available: true },
    ];
    const orders = Array.from({ length: 10 }, (_, idx) => ({
      id: idx + 1,
      store_id: 1,
      status: 'placed',
      rider_id: null,
    }));

    const mockDb = createTransactionalMockDb({ stores, riders, orders });

    await Promise.all(
      orders.map((order) =>
        mockDb.runInTx(async (client) => {
          const { order: accepted } = await transitionOrder(
            client,
            order.id,
            ORDER_STATUSES.ACCEPTED
          );
          return assignNearestRiderInTx(client, accepted);
        })
      )
    );

    for (const rider of riders) {
      const held = orders.filter((o) => o.rider_id === rider.id);
      expect(held.length).toBeLessThanOrEqual(2);
      expect(held).toHaveLength(2);
      expect(rider.is_available).toBe(false);
    }

    expect(orders.filter((o) => o.status === 'rider_assigned')).toHaveLength(6);
    expect(orders.filter((o) => o.status === 'accepted')).toHaveLength(4);
  });

  test('assigns nearest free rider by Haversine distance and skips full riders', async () => {
    const stores = [{ id: 1, name: 'Sitabuldi Hub', lat: 21.1458, lng: 79.0882 }];
    const riders = [
      { id: 1, user_id: 10, lat: 21.1459, lng: 79.0883, is_available: false },
      { id: 2, user_id: 11, lat: 21.19, lng: 79.0882, is_available: true },
      { id: 3, user_id: 12, lat: 21.15, lng: 79.0882, is_available: true },
    ];
    const orders = [{ id: 50, store_id: 1, status: 'accepted', rider_id: null }];

    const mockDb = createTransactionalMockDb({ stores, riders, orders });
    const result = await mockDb.runInTx((c) => assignNearestRiderInTx(c, orders[0]));

    expect(result.assigned).toBe(true);
    expect(result.riderId).toBe(3);
    expect(orders[0].status).toBe('rider_assigned');
    expect(orders[0].rider_id).toBe(3);
  });
});
