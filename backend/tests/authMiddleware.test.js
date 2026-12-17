const jwt = require('jsonwebtoken');
const config = require('../src/config/env');
const { authenticate, requireRole } = require('../src/middleware/auth');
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

describe('Auth & Server-Side RBAC Middleware', () => {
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

  test('attaches decoded user and blocks RIDER from ADMIN role middleware with 403', async () => {
    const req = { headers: { authorization: `Bearer ${riderToken}` } };
    const authErr = await runMiddleware(authenticate, req);
    expect(authErr).toBeNull();
    expect(req.user.role).toBe('RIDER');

    const roleErr = await runMiddleware(requireRole('ADMIN'), req);
    expect(roleErr).toBeInstanceOf(AppError);
    expect(roleErr.statusCode).toBe(403);
  });

  test('attaches decoded user and blocks ADMIN from RIDER role middleware with 403', async () => {
    const req = { headers: { authorization: `Bearer ${adminToken}` } };
    const authErr = await runMiddleware(authenticate, req);
    expect(authErr).toBeNull();
    expect(req.user.role).toBe('ADMIN');

    const roleErr = await runMiddleware(requireRole('RIDER'), req);
    expect(roleErr).toBeInstanceOf(AppError);
    expect(roleErr.statusCode).toBe(403);
  });

  test('all admin and rider routers enforce authenticate + role guards at router level', async () => {
    const adminRouters = [ordersRouter, ridersRouter, storesRouter, statsRouter];
    for (const router of adminRouters) {
      const middlewares = router.stack.filter((layer) => !layer.route).map((l) => l.handle);
      expect(middlewares).toContain(authenticate);

      const riderReq = { user: { role: 'RIDER', riderId: 1 } };
      const roleCheckLayer = middlewares.find((fn) => fn !== authenticate);
      const err = await runMiddleware(roleCheckLayer, riderReq);
      expect(err).toBeInstanceOf(AppError);
      expect(err.statusCode).toBe(403);
    }

    const riderMiddlewares = riderSelfRouter.stack
      .filter((layer) => !layer.route)
      .map((l) => l.handle);
    expect(riderMiddlewares).toContain(authenticate);
    const adminReq = { user: { role: 'ADMIN', riderId: null } };
    const riderRoleLayer = riderMiddlewares.find((fn) => fn !== authenticate);
    const err = await runMiddleware(riderRoleLayer, adminReq);
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(403);
  });
});
