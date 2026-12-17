const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const config = require('../config/env');
const { authenticate } = require('../middleware/auth');
const { AppError } = require('../services/orderStateMachine');

const router = express.Router();

async function handleLogin(req, res, next) {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      throw new AppError('Email and password are required', 400, 'VALIDATION_ERROR');
    }

    const normalizedEmail = String(email).trim().toLowerCase();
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

    const user = rows[0];
    const passwordMatches = await bcrypt.compare(String(password), user.password_hash);
    if (!passwordMatches) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const tokenPayload = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      riderId: user.rider_id || null,
    };

    const token = jwt.sign(tokenPayload, config.jwtSecret, {
      expiresIn: config.jwtExpiresIn,
    });

    return res.json({
      token,
      user: tokenPayload,
    });
  } catch (err) {
    return next(err);
  }
}

router.post('/login', handleLogin);

router.get('/api/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

module.exports = {
  authRouter: router,
  handleLogin,
};
