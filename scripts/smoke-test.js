#!/usr/bin/env node
/**
 * Deployment & local verification smoke test.
 * Usage:
 *   node scripts/smoke-test.js http://localhost:5000
 *   node scripts/smoke-test.js https://your-render-backend.onrender.com
 */

const baseUrl = (process.argv[2] || process.env.API_URL || 'http://localhost:5000').replace(
  /\/$/,
  ''
);

const ADMIN_EMAIL = process.env.SMOKE_ADMIN_EMAIL || 'admin@beram.delivery';
const ADMIN_PASS = process.env.SMOKE_ADMIN_PASS || 'Admin@123';
const RIDER_EMAIL = process.env.SMOKE_RIDER_EMAIL || 'rider1@beram.delivery';
const RIDER_PASS = process.env.SMOKE_RIDER_PASS || 'Rider@123';

let passed = 0;
let failed = 0;

function record(ok, name, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } else {
    failed += 1;
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

async function httpJson(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function main() {
  console.log(`\nRunning BeRam Smoke Test against: ${baseUrl}\n`);

  // 1. Health check
  const health = await httpJson('/health');
  record(
    health.status === 200 && health.body.status === 'ok',
    'GET /health',
    `status=${health.status}`
  );

  // 2. Unauthenticated rejection check
  const unauth = await httpJson('/api/orders');
  record(unauth.status === 401, 'Unauthenticated GET /api/orders rejected', `status=${unauth.status}`);

  // 3. Admin login
  const adminLogin = await httpJson('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASS }),
  });
  const adminToken = adminLogin.body?.token;
  record(
    adminLogin.status === 200 && Boolean(adminToken) && adminLogin.body?.user?.role === 'ADMIN',
    'POST /auth/login (ADMIN)',
    `status=${adminLogin.status}`
  );

  // 4. Rider login
  const riderLogin = await httpJson('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: RIDER_EMAIL, password: RIDER_PASS }),
  });
  const riderToken = riderLogin.body?.token;
  record(
    riderLogin.status === 200 && Boolean(riderToken) && riderLogin.body?.user?.role === 'RIDER',
    'POST /auth/login (RIDER)',
    `status=${riderLogin.status}`
  );

  // 5. Admin lists orders (paginated)
  if (adminToken) {
    const adminOrders = await httpJson('/api/orders?page=1&limit=10', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    record(
      adminOrders.status === 200 && Array.isArray(adminOrders.body?.orders),
      'ADMIN GET /api/orders',
      `status=${adminOrders.status}, returned=${adminOrders.body?.orders?.length ?? 0}, total=${adminOrders.body?.pagination?.total ?? 0}`
    );
  } else {
    record(false, 'ADMIN GET /api/orders', 'Skipped due to failed admin login');
  }

  // 6. Rider lists own orders
  if (riderToken) {
    const riderOrders = await httpJson('/api/rider/orders', {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    record(
      riderOrders.status === 200 && Array.isArray(riderOrders.body?.orders),
      'RIDER GET /api/rider/orders',
      `status=${riderOrders.status}, count=${riderOrders.body?.orders?.length ?? 0}`
    );
  } else {
    record(false, 'RIDER GET /api/rider/orders', 'Skipped due to failed rider login');
  }

  // 7. Role restriction check: Rider blocked from Admin endpoints (403)
  if (riderToken) {
    const forbiddenAdmin = await httpJson('/api/orders', {
      headers: { Authorization: `Bearer ${riderToken}` },
    });
    record(
      forbiddenAdmin.status === 403,
      'Role restriction: RIDER blocked from ADMIN GET /api/orders',
      `status=${forbiddenAdmin.status}`
    );
  } else {
    record(false, 'Role restriction: RIDER blocked from ADMIN GET /api/orders', 'Skipped');
  }

  // 8. Role restriction check: Admin blocked from Rider-only endpoints (403)
  if (adminToken) {
    const forbiddenRider = await httpJson('/api/rider/orders', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    record(
      forbiddenRider.status === 403,
      'Role restriction: ADMIN blocked from RIDER GET /api/rider/orders',
      `status=${forbiddenRider.status}`
    );
  } else {
    record(false, 'Role restriction: ADMIN blocked from RIDER GET /api/rider/orders', 'Skipped');
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Smoke test crashed:', err);
  process.exit(1);
});
