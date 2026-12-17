jest.mock('../src/config/db', () => ({
  query: jest.fn(),
  withTransaction: jest.fn(),
  pool: { end: jest.fn() },
}));

jest.mock('../src/services/socket.service', () => ({
  emitOrderEvent: jest.fn(),
  emitRiderPosition: jest.fn(),
  emitRiderUpdated: jest.fn(),
}));

jest.mock('../src/services/assignment.service', () => ({
  getFormattedOrder: jest.fn(),
  getFormattedRider: jest.fn(),
  syncRiderAvailabilityInTx: jest.fn(),
  assignWaitingAcceptedOrders: jest.fn(),
}));

const db = require('../src/config/db');
const { stepTowards } = require('../src/utils/geo');
const socketService = require('../src/services/socket.service');
const assignmentService = require('../src/services/assignment.service');
const { runAutoCancelTick } = require('../src/jobs/autoCancel.job');
const {
  advanceRiderStep,
  runSimulationTick,
  resetSimulationState,
} = require('../src/jobs/riderSimulation.job');

describe('Phase 4: Auto-Cancel Job & Rider Movement Simulation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetSimulationState();
  });

  test('auto-cancel selects placed orders > 2 minutes with FOR UPDATE SKIP LOCKED, cancels via transitionOrder, and emits socket events', async () => {
    const staleOrders = [
      { id: 10, status: 'placed', rider_id: null, created_at: new Date(Date.now() - 180_000) },
      { id: 11, status: 'placed', rider_id: null, created_at: new Date(Date.now() - 125_000) },
    ];

    const executedQueries = [];
    const mockClient = {
      async query(sql, params) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        executedQueries.push({ sql: normalized, params });

        if (normalized.includes('FROM orders WHERE status = $1 AND created_at < NOW()')) {
          return { rows: staleOrders.map((o) => ({ id: o.id })) };
        }
        if (normalized.startsWith('SELECT * FROM orders WHERE id = $1 FOR UPDATE')) {
          const found = staleOrders.find((o) => o.id === params[0]);
          return { rows: found ? [{ ...found }] : [] };
        }
        if (normalized.startsWith('UPDATE orders SET status = $1')) {
          const [status, riderId, id] = params;
          const target = staleOrders.find((o) => o.id === id);
          if (target) {
            target.status = status;
            target.rider_id = riderId;
          }
          return { rows: target ? [{ ...target }] : [] };
        }
        return { rows: [] };
      },
    };

    db.withTransaction.mockImplementation(async (fn) => fn(mockClient));
    assignmentService.getFormattedOrder.mockImplementation(async (_c, id) => ({
      id,
      status: 'cancelled',
      rider_id: null,
    }));

    const cancelledCount = await runAutoCancelTick();

    expect(cancelledCount).toBe(2);
    expect(executedQueries[0].sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(executedQueries[0].params).toEqual(['placed', 120]);
    expect(staleOrders.every((o) => o.status === 'cancelled')).toBe(true);
    expect(socketService.emitOrderEvent).toHaveBeenCalledTimes(2);
    expect(socketService.emitOrderEvent).toHaveBeenCalledWith('order:updated', {
      id: 10,
      status: 'cancelled',
      rider_id: null,
    });
  });

  test('auto-cancel leaves orders untouched when no placed orders exceed 2 minutes', async () => {
    const mockClient = {
      async query() {
        return { rows: [] };
      },
    };
    db.withTransaction.mockImplementation(async (fn) => fn(mockClient));

    const cancelledCount = await runAutoCancelTick();
    expect(cancelledCount).toBe(0);
    expect(socketService.emitOrderEvent).not.toHaveBeenCalled();
  });

  test('stepTowards clamps final step exactly to target coordinates without overshooting', () => {
    const start = { lat: 21.1458, lng: 79.0882 };
    const target = { lat: 21.1465, lng: 79.0885 }; // ~0.084 km away (< 0.25 km default step)

    const result = stepTowards(start.lat, start.lng, target.lat, target.lng, 0.25);
    expect(result.arrived).toBe(true);
    expect(result.lat).toBe(target.lat);
    expect(result.lng).toBe(target.lng);
    expect(result.remainingKm).toBe(0);
  });

  test('advanceRiderStep moves rider to store -> picked_up, then to customer -> delivered, frees rider, and triggers retry queue', async () => {
    const riderState = { id: 1, user_id: 2, lat: 21.145, lng: 79.088, is_available: false };
    const orderState = {
      id: 77,
      status: 'rider_assigned',
      rider_id: 1,
      store_lat: 21.1455, // < 0.25 km from riderState
      store_lng: 79.0881,
      customer_lat: 21.146, // < 0.25 km from store
      customer_lng: 79.0883,
    };

    const mockClient = {
      async query(sql, params) {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        if (normalized.startsWith('SELECT id, user_id, lat, lng, is_available FROM riders WHERE id = $1 FOR UPDATE')) {
          return { rows: [{ ...riderState }] };
        }
        if (normalized.includes('FROM orders o JOIN stores s')) {
          if (!['rider_assigned', 'picked_up'].includes(orderState.status)) {
            return { rows: [] };
          }
          return { rows: [{ ...orderState }] };
        }
        if (normalized.startsWith('UPDATE riders SET lat = $1, lng = $2 WHERE id = $3')) {
          riderState.lat = params[0];
          riderState.lng = params[1];
          return { rows: [] };
        }
        if (normalized.startsWith('SELECT * FROM orders WHERE id = $1 FOR UPDATE')) {
          return { rows: [{ ...orderState }] };
        }
        if (normalized.startsWith('UPDATE orders SET status = $1')) {
          orderState.status = params[0];
          orderState.rider_id = params[1];
          return { rows: [{ ...orderState }] };
        }
        return { rows: [] };
      },
    };

    db.withTransaction.mockImplementation(async (fn) => fn(mockClient));
    assignmentService.syncRiderAvailabilityInTx.mockImplementation(async () => {
      riderState.is_available = true;
      return { activeCount: 0, isAvailable: true };
    });
    assignmentService.getFormattedOrder.mockImplementation(async () => ({ ...orderState }));
    assignmentService.getFormattedRider.mockImplementation(async () => ({ ...riderState }));
    assignmentService.assignWaitingAcceptedOrders.mockResolvedValue([]);

    // Step 1: Rider reaches store -> snaps to store & transitions rider_assigned -> picked_up
    await advanceRiderStep(1, { persistPosition: false });

    expect(orderState.status).toBe('picked_up');
    expect(riderState.lat).toBe(orderState.store_lat);
    expect(riderState.lng).toBe(orderState.store_lng);
    expect(socketService.emitRiderPosition).toHaveBeenCalledWith(
      expect.objectContaining({ id: 1, lat: orderState.store_lat, lng: orderState.store_lng })
    );
    expect(socketService.emitOrderEvent).toHaveBeenCalledWith(
      'order:updated',
      expect.objectContaining({ id: 77, status: 'picked_up' })
    );
    expect(assignmentService.assignWaitingAcceptedOrders).not.toHaveBeenCalled();

    // Step 2: Rider reaches customer -> snaps to customer, transitions picked_up -> delivered, frees slot & runs retry queue
    await advanceRiderStep(1, { persistPosition: true });

    expect(orderState.status).toBe('delivered');
    expect(riderState.lat).toBe(orderState.customer_lat);
    expect(riderState.lng).toBe(orderState.customer_lng);
    expect(assignmentService.syncRiderAvailabilityInTx).toHaveBeenCalledWith(mockClient, 1);
    expect(assignmentService.assignWaitingAcceptedOrders).toHaveBeenCalledTimes(1);
    expect(socketService.emitOrderEvent).toHaveBeenLastCalledWith(
      'order:updated',
      expect.objectContaining({ id: 77, status: 'delivered' })
    );
  });

  test('runSimulationTick isolates per-rider errors so other riders continue moving', async () => {
    db.query.mockResolvedValue({
      rows: [{ rider_id: 1 }, { rider_id: 2 }],
    });

    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const rider2Updates = [];

    db.withTransaction
      .mockRejectedValueOnce(new Error('Transient lock failure on rider 1'))
      .mockImplementationOnce(async (fn) => {
        const client = {
          async query(sql, params) {
            const normalized = sql.replace(/\s+/g, ' ').trim();
            if (normalized.startsWith('SELECT id, user_id')) {
              return { rows: [{ id: 2, user_id: 3, lat: 21.1, lng: 79.0, is_available: true }] };
            }
            if (normalized.includes('FROM orders o JOIN stores s')) {
              return {
                rows: [
                  {
                    id: 88,
                    status: 'rider_assigned',
                    store_lat: 21.15,
                    store_lng: 79.05,
                    customer_lat: 21.16,
                    customer_lng: 79.06,
                  },
                ],
              };
            }
            rider2Updates.push({ sql: normalized, params });
            return { rows: [] };
          },
        };
        return fn(client);
      });

    await runSimulationTick();

    expect(socketService.emitRiderPosition).toHaveBeenCalledTimes(1);
    expect(socketService.emitRiderPosition).toHaveBeenCalledWith(
      expect.objectContaining({ id: 2, target_order_id: 88 })
    );
    expect(rider2Updates.length).toBe(0); // Tick 1 buffers in memory; Socket.IO still emitted
    consoleErrorSpy.mockRestore();
  });
});
