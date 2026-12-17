const { AppError } = require('../services/orderStateMachine');

function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route ${req.method} ${req.originalUrl} not found`,
    code: 'NOT_FOUND',
  });
}

function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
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

  console.error('Unhandled error:', err);
  return res.status(500).json({
    error: 'Internal server error',
    code: 'INTERNAL_ERROR',
  });
}

module.exports = {
  notFoundHandler,
  errorHandler,
};
