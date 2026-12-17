const express = require('express');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { ACTIVE_RIDER_STATUSES, AppError } = require('../services/orderStateMachine');
const { ORDER_FULL_SELECT } = require('../services/assignment.service');

const router = express.Router();

router.use(authenticate, requireRole('RIDER'));

router.get('/profile', async (req, res, next) => {
  try {
    if (!req.user.riderId) {
      throw new AppError('Rider profile not linked to this user', 404, 'RIDER_NOT_FOUND');
    }

    const { rows } = await db.query(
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
            AND o.status = ANY($2::text[])
        ) AS active_orders_count,
        (
          SELECT COUNT(*)::int
          FROM orders o
          WHERE o.rider_id = r.id
            AND o.status = 'delivered'
        ) AS delivered_orders_count
      FROM riders r
      JOIN users u ON u.id = r.user_id
      WHERE r.id = $1`,
      [req.user.riderId, ACTIVE_RIDER_STATUSES]
    );

    if (rows.length === 0) {
      throw new AppError('Rider profile not found', 404, 'RIDER_NOT_FOUND');
    }

    res.json({ rider: rows[0] });
  } catch (err) {
    next(err);
  }
});

router.get('/orders', async (req, res, next) => {
  try {
    if (!req.user.riderId) {
      throw new AppError('Rider profile not linked to this user', 404, 'RIDER_NOT_FOUND');
    }

    const { rows } = await db.query(
      `${ORDER_FULL_SELECT}
       WHERE o.rider_id = $1
       ORDER BY
         CASE WHEN o.status IN ('rider_assigned', 'picked_up') THEN 0 ELSE 1 END,
         o.created_at DESC,
         o.id DESC`,
      [req.user.riderId]
    );

    res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
