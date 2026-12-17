const {
  assignSpecificRiderInTx,
  assignNearestRiderInTx,
} = require('../src/services/assignment.service');
const { AppError, MAX_ACTIVE_ORDERS_PER_RIDER } = require('../src/services/orderStateMachine');

/**
 * In-memory transactional DB mock that implements row-level mutex locking (FOR UPDATE)
 * so we can test concurrent race conditions deterministically without requiring
 * an external Postgres daemon during unit tests.
 */
function createTransactionalMockDb({ stores, riders, orders }) {
  const lockedRiderIds = new Set();
  const waitQueue = [];

  async function acquireRiderLock(riderId) {
    while (lockedRiderIds.has(riderId)) {
      await new Promise((resolve) => waitQueue.push(resolve));
    }
    lockedRiderIds.add(riderId);
  }

  function releaseLocks(heldLocks) {
    for (const rId of heldLocks) {
      lockedRiderIds.delete(rId);
    }
    const resolvers = waitQueue.splice(0, waitQueue.length);
    resolvers.forEach((fn) => fn());
  }

  async function runInTx(fn) {
    const heldLocks = new Set();
    const client = {
      async query(sql, params = []) {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        if (normalized.startsWith('SELECT id, user_id, lat, lng, is_available FROM riders WHERE id = $1 FOR UPDATE')) {
          const riderId = params[0];
          await acquireRiderLock(riderId);
          heldLocks.add(riderId);
          const found = riders.filter((r) => r.id === riderId).map((r) => ({ ...r }));
          return { rows: found };
        }

        if (normalized.startsWith('SELECT r.id, r.user_id, r.lat, r.lng, r.is_available FROM riders r WHERE r.is_available = TRUE')) {
          const available = riders
            .filter((r) => r.is_available)
            .sort((a, b) => a.id - b.id);
          for (const r of available) {
            await acquireRiderLock(r.id);
            heldLocks.add(r.id);
          }
          // Re-read after lock acquisition to match Postgres READ COMMITTED FOR UPDATE semantics
          const freshAvailable = riders
            .filter((r) => r.is_available)
            .sort((a, b) => a.id - b.id)
            .map((r) => ({ ...r }));
          return { rows: freshAvailable };
        }

        if (normalized.startsWith('SELECT id FROM orders WHERE rider_id = $1 AND status = ANY')) {
          const [riderId, statuses] = params;
          const matching = orders
            .filter((o) => o.rider_id === riderId && statuses.includes(o.status))
            .map((o) => ({ id: o.id }));
          return { rows: matching };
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
          const found = orders.filter((o) => o.id === orderId).map((o) => ({ ...o }));
          return { rows: found };
        }

        if (normalized.startsWith('SELECT id, name, lat, lng FROM stores WHERE id = $1')) {
          const storeId = params[0];
          const found = stores.filter((s) => s.id === storeId).map((s) => ({ ...s }));
          return { rows: found };
        }

        if (normalized.startsWith('UPDATE orders SET rider_id = $1, status = $2 WHERE id = $3')) {
          const [riderId, status, orderId] = params;
          const target = orders.find((o) => o.id === orderId);
          if (target) {
            target.rider_id = riderId;
            target.status = status;
          }
          return { rows: [] };
        }

        if (normalized.startsWith('UPDATE riders SET is_available = $1 WHERE id = $2')) {
          const [isAvailable, riderId] = params;
          const target = riders.find((r) => r.id === riderId);
          if (target) {
            target.is_available = isAvailable;
          }
          return { rows: [] };
        }

        throw new Error(`Unhandled mock SQL: ${normalized}`);
      },
    };

    try {
      return await fn(client);
    } finally {
      releaseLocks(heldLocks);
    }
  }

  return { runInTx };
}

describe('Rider 2-Order Limit & Nearest Auto-Assign', () => {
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

    const activeOnRider = orders.filter(
      (o) => o.rider_id === 1 && ['rider_assigned', 'picked_up'].includes(o.status)
    );
    expect(activeOnRider).toHaveLength(2);
    expect(orders[2].status).toBe('accepted');
    expect(orders[2].rider_id).toBeNull();
  });

  test('prevents race condition when 5 concurrent transactions try to assign to 1 rider', async () => {
    const stores = [{ id: 1, name: 'Sitabuldi Hub', lat: 21.1458, lng: 79.0882 }];
    const riders = [{ id: 1, user_id: 2, lat: 21.146, lng: 79.088, is_available: true }];
    const orders = [1, 2, 3, 4, 5].map((id) => ({
      id,
      store_id: 1,
      status: 'accepted',
      rider_id: null,
    }));

    const mockDb = createTransactionalMockDb({ stores, riders, orders });

    const results = await Promise.all(
      orders.map((order) => mockDb.runInTx((c) => assignNearestRiderInTx(c, order)))
    );

    const assignedCount = results.filter((r) => r.assigned).length;
    const unassignedCount = results.filter((r) => !r.assigned).length;

    expect(assignedCount).toBe(2);
    expect(unassignedCount).toBe(3);
    expect(riders[0].is_available).toBe(false);
    expect(orders.filter((o) => o.rider_id === 1)).toHaveLength(2);
    expect(orders.filter((o) => o.status === 'accepted')).toHaveLength(3);
  });

  test('assigns nearest free rider by Haversine distance and skips full riders', async () => {
    const stores = [{ id: 1, name: 'Sitabuldi Hub', lat: 21.1458, lng: 79.0882 }];
    const riders = [
      // Rider 1 is very close but already has 2 active orders
      { id: 1, user_id: 10, lat: 21.1459, lng: 79.0883, is_available: false },
      // Rider 2 is ~5 km away and free
      { id: 2, user_id: 11, lat: 21.19, lng: 79.0882, is_available: true },
      // Rider 3 is ~0.5 km away and free -> should be picked!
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
