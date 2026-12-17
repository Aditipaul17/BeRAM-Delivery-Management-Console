const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { rateLimit } = require('express-rate-limit');
const db = require('../config/db');
const config = require('../config/env');
const { authenticate } = require('../middleware/auth');
const { validateBody, loginSchema } = require('../middleware/validate');
const { AppError } = require('../services/orderStateMachine');

const router = express.Router();

// Protect login against brute-force attempts
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: 'Too many login attempts. Please try again in 15 minutes.',
      code: 'RATE_LIMITED',
    });
  },
});

/**
 * Sanitizes user data so `password_hash` can never leak into any JWT or API response.
 */
function toSafeUserPayload(userRow) {
  return {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    role: userRow.role,
    riderId: userRow.rider_id || null,
  };
}

async function handleLogin(req, res, next) {
  try {
    const { email, password } = req.body;
    const normalizedEmail = email.toLowerCase();

    const { rows } = await db.query(
      `SELECT u.id, u.name, u.email, u.password_hash, u.role, r.id AS rider_id
       FROM users u
       LEFT JOIN riders r ON r.user_id = u.id
       WHERE LOWER(u.email) = $1`,
      [normalizedEmail]
    );

    if (rows.length === 0) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const userRow = rows[0];
    const passwordMatches = await bcrypt.compare(password, userRow.password_hash);
    if (!passwordMatches) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const user = toSafeUserPayload(userRow);
    const token = jwt.sign(user, config.jwtSecret, {
      expiresIn: config.jwtExpiresIn,
    });

    return res.json({ token, user });
  } catch (err) {
    return next(err);
  }
}

router.post('/login', loginLimiter, validateBody(loginSchema), handleLogin);

router.get('/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

module.exports = {
  authRouter: router,
  loginLimiter,
  toSafeUserPayload,
  handleLogin,
};
