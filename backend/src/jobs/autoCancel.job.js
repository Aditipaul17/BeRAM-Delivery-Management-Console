const db = require('../config/db');
const config = require('../config/env');
const { ORDER_STATUSES } = require('../services/orderStateMachine');
const { getFormattedOrder } = require('../services/assignment.service');
const { emitOrderEvent } = require('../services/socket.service');

let timer = null;
let isRunning = false;

async function runAutoCancelTick() {
  if (isRunning) return 0;
  isRunning = true;

  try {
    const { rows } = await db.query(
      `UPDATE orders
       SET status = $1, cancelled_at = NOW()
       WHERE status = $2
         AND created_at <= NOW() - ($3 * INTERVAL '1 second')
       RETURNING id`,
      [ORDER_STATUSES.CANCELLED, ORDER_STATUSES.PLACED, config.autoCancelSeconds]
    );

    for (const row of rows) {
      const formatted = await getFormattedOrder(db, row.id);
      if (formatted) {
        emitOrderEvent('order:updated', formatted);
      }
    }

    return rows.length;
  } catch (err) {
    console.error('[autoCancelJob] Error cancelling stale orders:', err.message);
    return 0;
  } finally {
    isRunning = false;
  }
}

function startAutoCancelJob() {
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
