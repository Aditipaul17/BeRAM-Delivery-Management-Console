const jwt = require('jsonwebtoken');
const config = require('../src/config/env');
const { authenticate, requireRole, assertOrderOwnership } = require('../src/middleware/auth');
const {
  loginSchema,
  createOrderSchema,
  idParamSchema,
  validateBody,
  validateParams,
} = require('../src/middleware/validate');
const { errorHandler } = require('../src/middleware/errorHandler');
const { toSafeUserPayload } = require('../src/routes/auth.routes');
const { AppError } = require('../src/services/orderStateMachine');
const ordersRouter = require('../src/routes/orders.routes');
const ridersRouter = require('../src/routes/riders.routes');
const riderSelfRouter = require('../src/routes/riderSelf.routes');
const storesRouter = require('../src/routes/stores.routes');
const statsRouter = require('../src/routes/stats.routes');

function runMiddleware(middleware, req) {
  return new Promise((resolve) => {
    const res = {};
    middleware(req, res, (err) => resolve(err || null));
  });
}

describe('Phase 2: Auth, RBAC, Ownership, Zod Validation & Security', () => {
  const adminToken = jwt.sign(
    { id: 1, name: 'Admin', email: 'admin@beram.delivery', role: 'ADMIN', riderId: null },
    config.jwtSecret
  );
  const riderToken = jwt.sign(
    { id: 2, name: 'Rider 1', email: 'rider1@beram.delivery', role: 'RIDER', riderId: 1 },
    config.jwtSecret
  );

  test('rejects missing or invalid JWT tokens with 401', async () => {
    const missingErr = await runMiddleware(authenticate, { headers: {} });
    expect(missingErr).toBeInstanceOf(AppError);
    expect(missingErr.statusCode).toBe(401);

    const invalidErr = await runMiddleware(authenticate, {
      headers: { authorization: 'Bearer invalid.jwt.token' },
    });
    expect(invalidErr).toBeInstanceOf(AppError);
    expect(invalidErr.statusCode).toBe(401);
  });

  test('enforces role middleware: RIDER blocked from ADMIN, ADMIN blocked from RIDER', async () => {
    const riderReq = { headers: { authorization: `Bearer ${riderToken}` } };
    expect(await runMiddleware(authenticate, riderReq)).toBeNull();
    const riderToAdminErr = await runMiddleware(requireRole('ADMIN'), riderReq);
    expect(riderToAdminErr).toBeInstanceOf(AppError);
    expect(riderToAdminErr.statusCode).toBe(403);

    const adminReq = { headers: { authorization: `Bearer ${adminToken}` } };
    expect(await runMiddleware(authenticate, adminReq)).toBeNull();
    const adminToRiderErr = await runMiddleware(requireRole('RIDER'), adminReq);
    expect(adminToRiderErr).toBeInstanceOf(AppError);
    expect(adminToRiderErr.statusCode).toBe(403);
  });

  test('enforces order ownership: rider can read own order, blocked from another rider order', () => {
    const riderUser = { id: 2, role: 'RIDER', riderId: 1 };
    const ownOrder = { id: 10, rider_id: 1 };
    const otherRiderOrder = { id: 11, rider_id: 2 };
    const unassignedOrder = { id: 12, rider_id: null };

    expect(() => assertOrderOwnership(ownOrder, riderUser)).not.toThrow();
    expect(() => assertOrderOwnership(otherRiderOrder, riderUser)).toThrow(AppError);
    expect(() => assertOrderOwnership(unassignedOrder, riderUser)).toThrow(AppError);

    try {
      assertOrderOwnership(otherRiderOrder, riderUser);
    } catch (err) {
      expect(err.statusCode).toBe(403);
    }

    // Admin can view any order
    expect(() =>
      assertOrderOwnership(otherRiderOrder, { id: 1, role: 'ADMIN', riderId: null })
    ).not.toThrow();
  });

  test('all protected routers mount authenticate and role middleware on routes', async () => {
    // Check router-level guards on riders, stores, stats, riderSelf
    const adminOnlyRouters = [ridersRouter, storesRouter, statsRouter];
    for (const router of adminOnlyRouters) {
      const middlewares = router.stack.filter((l) => !l.route).map((l) => l.handle);
      expect(middlewares).toContain(authenticate);
      const roleLayer = middlewares.find((fn) => fn !== authenticate);
      const err = await runMiddleware(roleLayer, { user: { role: 'RIDER', riderId: 1 } });
      expect(err.statusCode).toBe(403);
    }

    // ordersRouter allows GET /:id for ADMIN|RIDER (with ownership check) and ADMIN on list/create/accept/cancel
    const orderAuthLayer = ordersRouter.stack.find((l) => !l.route)?.handle;
    expect(orderAuthLayer).toBe(authenticate);

    const riderMiddlewares = riderSelfRouter.stack.filter((l) => !l.route).map((l) => l.handle);
    expect(riderMiddlewares).toContain(authenticate);
    const riderRoleLayer = riderMiddlewares.find((fn) => fn !== authenticate);
    const adminErr = await runMiddleware(riderRoleLayer, { user: { role: 'ADMIN' } });
    expect(adminErr.statusCode).toBe(403);
  });

  test('never exposes password_hash in sanitized user payloads', () => {
    const dbRow = {
      id: 1,
      name: 'Ops Commander',
      email: 'admin@beram.delivery',
      password_hash: '$2b$10$secretHashValue',
      role: 'ADMIN',
      rider_id: null,
    };
    const safe = toSafeUserPayload(dbRow);
    expect(safe).not.toHaveProperty('password_hash');
    expect(Object.keys(safe)).toEqual(['id', 'name', 'email', 'role', 'riderId']);
  });

  test('Zod validation rejects bad login, coordinates, amount, and route IDs with 400', async () => {
    const badLogin = await runMiddleware(validateBody(loginSchema), {
      body: { email: 'not-an-email', password: '' },
    });
    expect(badLogin.statusCode).toBe(400);

    const badLat = await runMiddleware(validateBody(createOrderSchema), {
      body: { store_id: 1, customer_lat: 95, customer_lng: 79, amount: 250 },
    });
    expect(badLat.statusCode).toBe(400);

    const badLng = await runMiddleware(validateBody(createOrderSchema), {
      body: { store_id: 1, customer_lat: 21.1, customer_lng: -185, amount: 250 },
    });
    expect(badLng.statusCode).toBe(400);

    const badAmount = await runMiddleware(validateBody(createOrderSchema), {
      body: { store_id: 1, customer_lat: 21.1, customer_lng: 79.0, amount: 0 },
    });
    expect(badAmount.statusCode).toBe(400);

    const badId = await runMiddleware(validateParams(idParamSchema), {
      params: { id: 'abc' },
    });
    expect(badId.statusCode).toBe(400);
  });

  test('central error handler hides stack traces outside development mode', () => {
    let statusCode = null;
    let jsonPayload = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        jsonPayload = body;
        return this;
      },
    };

    const unexpected = new Error('Sensitive DB detail');
    errorHandler(unexpected, {}, res, () => {});
    expect(statusCode).toBe(500);
    expect(jsonPayload).toEqual({
      error: 'Internal server error',
      code: 'INTERNAL_ERROR',
    });
    expect(jsonPayload.stack).toBeUndefined();
  });
});
