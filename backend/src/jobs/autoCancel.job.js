const db = require('../config/db');
const config = require('../config/env');
const { ORDER_STATUSES, transitionOrder } = require('../services/orderStateMachine');
const { getFormattedOrder } = require('../services/assignment.service');
const { emitOrderEvent } = require('../services/socket.service');

let timer = null;
let isRunning = false;

/**
 * Cancels stale `placed` orders older than `autoCancelSeconds` (default 120s).
 *
 * Uses `FOR UPDATE SKIP LOCKED` inside a transaction so it never clashes with a
 * simultaneous `acceptOrder` call, and routes every cancellation through `transitionOrder`.
 */
async function runAutoCancelTick() {
  if (isRunning) return 0;
  isRunning = true;

  try {
    const cancelledOrders = await db.withTransaction(async (client) => {
      const staleRes = await client.query(
        `SELECT id
         FROM orders
         WHERE status = $1
           AND created_at < NOW() - ($2 * INTERVAL '1 second')
         FOR UPDATE SKIP LOCKED`,
        [ORDER_STATUSES.PLACED, config.autoCancelSeconds]
      );

      const updatedList = [];
      for (const row of staleRes.rows) {
        try {
          await transitionOrder(client, row.id, ORDER_STATUSES.CANCELLED);
          const formatted = await getFormattedOrder(client, row.id);
          if (formatted) updatedList.push(formatted);
        } catch (err) {
          console.error(`[autoCancelJob] Failed cancelling order #${row.id}:`, err.message);
        }
      }
      return updatedList;
    });

    for (const order of cancelledOrders) {
      emitOrderEvent('order:updated', order);
    }

    return cancelledOrders.length;
  } catch (err) {
    console.error('[autoCancelJob] Error cancelling stale orders:', err.message);
    return 0;
  } finally {
    isRunning = false;
  }
}

function startAutoCancelJob() {
  // Singleton guard: ensure only one interval runs per Node process
  if (timer) return;
  timer = setInterval(runAutoCancelTick, config.autoCancelIntervalMs);
  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

function stopAutoCancelJob() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = {
  runAutoCancelTick,
  startAutoCancelJob,
  stopAutoCancelJob,
};
