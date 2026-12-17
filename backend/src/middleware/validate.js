const { z } = require('zod');
const { AppError } = require('../services/orderStateMachine');

/**
 * Reusable Zod schemas for every API boundary.
 * All incoming request payloads, params, and query strings are parsed and coerced
 * through Zod before reaching controllers or database queries.
 */
const loginSchema = z.object({
  email: z.string({ required_error: 'Email is required' }).trim().email('Invalid email format'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(1, 'Password is required'),
});

const createOrderSchema = z.object({
  store_id: z.coerce
    .number({ invalid_type_error: 'store_id must be a number' })
    .int('store_id must be an integer')
    .positive('store_id must be a positive integer'),
  customer_lat: z.coerce
    .number({ invalid_type_error: 'customer_lat must be a number' })
    .finite('customer_lat must be finite')
    .min(-90, 'customer_lat must be between -90 and 90')
    .max(90, 'customer_lat must be between -90 and 90'),
  customer_lng: z.coerce
    .number({ invalid_type_error: 'customer_lng must be a number' })
    .finite('customer_lng must be finite')
    .min(-180, 'customer_lng must be between -180 and 180')
    .max(180, 'customer_lng must be between -180 and 180'),
  amount: z.coerce
    .number({ invalid_type_error: 'amount must be a number' })
    .finite('amount must be finite')
    .gt(0, 'amount must be greater than 0'),
});

const idParamSchema = z.object({
  id: z.coerce
    .number({ invalid_type_error: 'ID must be a number' })
    .int('ID must be an integer')
    .positive('ID must be a positive integer'),
});

const listOrdersQuerySchema = z.object({
  status: z
    .enum(['placed', 'accepted', 'rider_assigned', 'picked_up', 'delivered', 'cancelled'])
    .optional(),
  riderId: z.coerce.number().int().positive().optional(),
  activeOnly: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(250).default(50),
});

function formatZodIssues(zodError) {
  return zodError.issues.map((issue) => ({
    field: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}

function validateBody(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const details = formatZodIssues(parsed.error);
      return next(
        new AppError(details[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR', details)
      );
    }
    req.body = parsed.data;
    return next();
  };
}

function validateParams(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      const details = formatZodIssues(parsed.error);
      return next(
        new AppError(details[0]?.message || 'Invalid route parameter', 400, 'VALIDATION_ERROR', details)
      );
    }
    req.params = parsed.data;
    return next();
  };
}

function validateQuery(schema) {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      const details = formatZodIssues(parsed.error);
      return next(
        new AppError(details[0]?.message || 'Invalid query parameters', 400, 'VALIDATION_ERROR', details)
      );
    }
    req.query = parsed.data;
    return next();
  };
}

module.exports = {
  loginSchema,
  createOrderSchema,
  idParamSchema,
  listOrdersQuerySchema,
  validateBody,
  validateParams,
  validateQuery,
};
