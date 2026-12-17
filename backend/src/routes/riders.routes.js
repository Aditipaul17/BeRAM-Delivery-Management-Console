const express = require('express');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { idParamSchema, validateParams } = require('../middleware/validate');
const { ACTIVE_RIDER_STATUSES, AppError } = require('../services/orderStateMachine');
const { ORDER_FULL_SELECT } = require('../services/assignment.service');

const router = express.Router();

router.use(authenticate, requireRole('ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const { rows: riders } = await db.query(
      `SELECT
        r.id,
        r.user_id,
        u.name,
        u.email,
        r.lat,
        r.lng,
        r.is_available,
        (
          SELECT COUNT(*)::int
          FROM orders o
          WHERE o.rider_id = r.id
            AND o.status = ANY($1::text[])
        ) AS active_orders_count,
        (
          SELECT COUNT(*)::int
          FROM orders o
          WHERE o.rider_id = r.id
            AND o.status = 'delivered'
        ) AS delivered_orders_count
      FROM riders r
      JOIN users u ON u.id = r.user_id
      ORDER BY r.id ASC`,
      [ACTIVE_RIDER_STATUSES]
    );

    const { rows: activeOrders } = await db.query(
      `${ORDER_FULL_SELECT}
       WHERE o.rider_id IS NOT NULL
         AND o.status = ANY($1::text[])
       ORDER BY o.created_at ASC`,
      [ACTIVE_RIDER_STATUSES]
    );

    const ordersByRider = new Map();
    for (const order of activeOrders) {
      if (!ordersByRider.has(order.rider_id)) {
        ordersByRider.set(order.rider_id, []);
      }
      ordersByRider.get(order.rider_id).push(order);
    }

    const enriched = riders.map((rider) => ({
      ...rider,
      active_orders: ordersByRider.get(rider.id) || [],
    }));

    res.json({ riders: enriched });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', validateParams(idParamSchema), async (req, res, next) => {
  try {
    const riderId = Number(req.params.id);
    if (!Number.isInteger(riderId) || riderId <= 0) {
      throw new AppError('Invalid rider ID', 400, 'VALIDATION_ERROR');
    }

    const { rows } = await db.query(
      `SELECT
        r.id,
        r.user_id,
        u.name,
        u.email,
        r.lat,
        r.lng,
        r.is_available
      FROM riders r
      JOIN users u ON u.id = r.user_id
      WHERE r.id = $1`,
      [riderId]
    );

    if (rows.length === 0) {
      throw new AppError('Rider not found', 404, 'RIDER_NOT_FOUND');
    }

    const { rows: orders } = await db.query(
      `${ORDER_FULL_SELECT}
       WHERE o.rider_id = $1
       ORDER BY o.created_at DESC, o.id DESC`,
      [riderId]
    );

    const activeOrders = orders.filter((o) => ACTIVE_RIDER_STATUSES.includes(o.status));

    res.json({
      rider: {
        ...rows[0],
        active_orders_count: activeOrders.length,
        active_orders: activeOrders,
        recent_orders: orders.slice(0, 20),
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
