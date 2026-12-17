const { ZodError } = require('zod');
const config = require('../config/env');
const { AppError } = require('../services/orderStateMachine');

function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route ${req.method} ${req.originalUrl} not found`,
    code: 'NOT_FOUND',
  });
}

/**
 * Centralized Express error handler.
 * Returns clean structured JSON errors and suppresses stack traces in production.
 */
function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    const payload = {
      error: err.message,
      code: err.code,
    };
    if (err.details) {
      payload.details = err.details;
    }
    return res.status(err.statusCode).json(payload);
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      error: err.issues[0]?.message || 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        field: issue.path.join('.') || 'body',
        message: issue.message,
      })),
    });
  }

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'Malformed JSON request body',
      code: 'INVALID_JSON',
    });
  }

  if (err && err.message && err.message.startsWith('CORS blocked')) {
    return res.status(403).json({
      error: err.message,
      code: 'CORS_FORBIDDEN',
    });
  }

  if (err && err.code === '23505') {
    return res.status(409).json({
      error: 'Duplicate record violates unique constraint',
      code: 'CONFLICT',
    });
  }

  if (err && err.code === '23503') {
    return res.status(400).json({
      error: 'Referenced entity does not exist',
      code: 'FOREIGN_KEY_VIOLATION',
    });
  }

  if (config.nodeEnv !== 'test') {
    console.error('Unhandled error:', err);
  }

  const response = {
    error: 'Internal server error',
    code: 'INTERNAL_ERROR',
  };

  if (config.nodeEnv === 'development' && err?.stack) {
    response.stack = err.stack;
  }

  return res.status(500).json(response);
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
