const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { AppError } = require('../services/orderStateMachine');

/**
 * Verifies the Bearer JWT from the Authorization header and attaches `req.user`.
 * Rejects missing, malformed, or expired tokens with HTTP 401.
 */
function authenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('Authentication token is required', 401, 'UNAUTHORIZED'));
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return next(new AppError('Authentication token is required', 401, 'UNAUTHORIZED'));
  }

  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    req.user = decoded;
    return next();
  } catch (_err) {
    return next(new AppError('Invalid or expired token', 401, 'INVALID_TOKEN'));
  }
}

/**
 * Server-side role authorization middleware.
 * Ensures only users whose JWT role is in `allowedRoles` can access the route.
 */
function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          `Access denied. Required role: ${allowedRoles.join(' or ')}`,
          403,
          'FORBIDDEN'
        )
      );
    }
    return next();
  };
}

/**
 * Enforces order ownership: ADMIN can view any order, while RIDER can view
 * ONLY orders assigned to their own `riderId`.
 */
function assertOrderOwnership(order, user) {
  if (!user) {
    throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
  }
  if (user.role === 'ADMIN') {
    return;
  }
  if (user.role === 'RIDER') {
    if (!user.riderId || order.rider_id !== user.riderId) {
      throw new AppError('You can only view your own assigned orders', 403, 'FORBIDDEN');
    }
    return;
  }
  throw new AppError('Access denied', 403, 'FORBIDDEN');
}

module.exports = {
  authenticate,
  requireRole,
  assertOrderOwnership,
};
