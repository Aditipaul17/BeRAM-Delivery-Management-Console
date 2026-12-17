const express = require('express');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { ORDER_STATUSES, ACTIVE_RIDER_STATUSES } = require('../services/orderStateMachine');

const router = express.Router();

router.use(authenticate, requireRole('ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const [statusRes, riderRes, summaryRes] = await Promise.all([
      db.query(
        `SELECT status, COUNT(*)::int AS count
         FROM orders
         GROUP BY status`
      ),
      db.query(
        `SELECT
          r.id AS rider_id,
          u.name AS rider_name,
          r.is_available,
          COUNT(o.id)::int AS total_orders,
          COUNT(o.id) FILTER (WHERE o.status = 'delivered')::int AS delivered_orders,
          COUNT(o.id) FILTER (WHERE o.status = ANY($1::text[]))::int AS active_orders,
          COALESCE(
            ROUND(
              AVG(EXTRACT(EPOCH FROM (o.delivered_at - o.created_at)) / 60.0)
              FILTER (WHERE o.status = 'delivered' AND o.delivered_at IS NOT NULL),
              2
            ),
            0
          )::float8 AS avg_delivery_minutes
        FROM riders r
        JOIN users u ON u.id = r.user_id
        LEFT JOIN orders o ON o.rider_id = r.id
        GROUP BY r.id, u.name, r.is_available
        ORDER BY delivered_orders DESC, total_orders DESC, r.id ASC`,
        [ACTIVE_RIDER_STATUSES]
      ),
      db.query(
        `SELECT
          COUNT(*)::int AS total_orders,
          COUNT(*) FILTER (WHERE status = 'cancelled')::int AS cancelled_orders,
          COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered_orders,
          COALESCE(SUM(amount) FILTER (WHERE status = 'delivered'), 0)::float8 AS delivered_revenue,
          COALESCE(
            ROUND(
              AVG(EXTRACT(EPOCH FROM (delivered_at - created_at)) / 60.0)
              FILTER (WHERE status = 'delivered' AND delivered_at IS NOT NULL),
              2
            ),
            0
          )::float8 AS avg_delivery_minutes
        FROM orders`
      ),
    ]);

    const statusCounts = {};
    for (const status of Object.values(ORDER_STATUSES)) {
      statusCounts[status] = 0;
    }
    for (const row of statusRes.rows) {
      statusCounts[row.status] = row.count;
    }

    const summary = summaryRes.rows[0] || {
      total_orders: 0,
      cancelled_orders: 0,
      delivered_orders: 0,
      delivered_revenue: 0,
      avg_delivery_minutes: 0,
    };

    const cancelRate =
      summary.total_orders > 0
        ? Number(((summary.cancelled_orders / summary.total_orders) * 100).toFixed(2))
        : 0;

    res.json({
      statusCounts,
      ordersPerRider: riderRes.rows,
      summary: {
        ...summary,
        cancel_rate_percent: cancelRate,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
