const express = require('express');
const db = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(authenticate, requireRole('ADMIN'));

router.get('/', async (req, res, next) => {
  try {
    const { rows } = await db.query('SELECT id, name, lat, lng FROM stores ORDER BY id ASC');
    res.json({ stores: rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
