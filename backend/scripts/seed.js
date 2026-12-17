require('dotenv').config();
const bcrypt = require('bcrypt');
const { pool } = require('../src/config/db');
const { initDb } = require('../src/db/init');

const ADMIN_EMAIL = 'admin@beram.delivery';
const ADMIN_PASS = 'Admin@123';
const RIDER_PASS = 'Rider@123';

const STORES = [
  { name: 'Sitabuldi Central Kitchen', lat: 21.1458, lng: 79.0882 },
  { name: 'Dharampeth Fresh Mart', lat: 21.1404, lng: 79.0615 },
  { name: 'Civil Lines Bistro Hub', lat: 21.1536, lng: 79.0762 },
  { name: 'Sadar Bazaar Express', lat: 21.1618, lng: 79.0835 },
  { name: 'Wardha Road Cloud Hub', lat: 21.1145, lng: 79.0695 },
  { name: 'Manish Nagar Superstore', lat: 21.0974, lng: 79.0653 },
];

const RIDERS = [
  { name: 'Aarav Sharma (Demo)', email: 'rider1@beram.delivery', lat: 21.1472, lng: 79.0865 },
  { name: 'Vihaan Verma', email: 'rider2@beram.delivery', lat: 21.1391, lng: 79.0642 },
  { name: 'Rohan Deshmukh', email: 'rider3@beram.delivery', lat: 21.1552, lng: 79.0744 },
  { name: 'Kabir Joshi', email: 'rider4@beram.delivery', lat: 21.1604, lng: 79.0861 },
  { name: 'Arjun Kulkarni', email: 'rider5@beram.delivery', lat: 21.1178, lng: 79.0718 },
  { name: 'Aditya Nair', email: 'rider6@beram.delivery', lat: 21.1012, lng: 79.0669 },
  { name: 'Siddharth Rao', email: 'rider7@beram.delivery', lat: 21.1495, lng: 79.0942 },
  { name: 'Pranav Patil', email: 'rider8@beram.delivery', lat: 21.1322, lng: 79.0794 },
  { name: 'Nikhil Gupta', email: 'rider9@beram.delivery', lat: 21.1511, lng: 79.0598 },
  { name: 'Karan Thakur', email: 'rider10@beram.delivery', lat: 21.1246, lng: 79.0888 },
];

function jitterCoord(base, maxOffsetDeg = 0.022) {
  const offset = (Math.random() * 2 - 1) * maxOffsetDeg;
  return Number((base + offset).toFixed(6));
}

function randomAmount() {
  return Number((149 + Math.random() * 850).toFixed(2));
}

async function seed({ reset = false } = {}) {
  await initDb();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (reset) {
      await client.query(
        'TRUNCATE TABLE orders, riders, stores, users RESTART IDENTITY CASCADE'
      );
    }

    const adminHash = await bcrypt.hash(ADMIN_PASS, 10);
    const riderHash = await bcrypt.hash(RIDER_PASS, 10);

    // 1. Upsert Admin user (idempotent)
    await client.query(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'ADMIN')
       ON CONFLICT (email) DO UPDATE
       SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash`,
      ['Ops Commander', ADMIN_EMAIL, adminHash]
    );

    // 2. Upsert 6 Nagpur Stores (idempotent by unique store name)
    const storeRows = [];
    for (const store of STORES) {
      const res = await client.query(
        `INSERT INTO stores (name, lat, lng)
         VALUES ($1, $2, $3)
         ON CONFLICT (name) DO UPDATE
         SET lat = EXCLUDED.lat, lng = EXCLUDED.lng
         RETURNING *`,
        [store.name, store.lat, store.lng]
      );
      storeRows.push(res.rows[0]);
    }

    // 3. Upsert 10 Riders around Nagpur (idempotent by unique email + user_id)
    const riderRows = [];
    for (const rider of RIDERS) {
      const userRes = await client.query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, 'RIDER')
         ON CONFLICT (email) DO UPDATE
         SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash
         RETURNING id`,
        [rider.name, rider.email, riderHash]
      );

      const riderRes = await client.query(
        `INSERT INTO riders (user_id, lat, lng, is_available)
         VALUES ($1, $2, $3, TRUE)
         ON CONFLICT (user_id) DO UPDATE
         SET lat = EXCLUDED.lat, lng = EXCLUDED.lng
         RETURNING *`,
        [userRes.rows[0].id, rider.lat, rider.lng]
      );
      riderRows.push(riderRes.rows[0]);
    }

    // 4. Seed 200 Orders across all statuses only when orders table is empty (or --reset)
    const countRes = await client.query('SELECT COUNT(*)::int AS total FROM orders');
    let insertedOrders = 0;

    if (countRes.rows[0].total === 0) {
      // 14 active orders assigned across 10 riders (strictly <= 2 per rider)
      const activeAssignments = [
        { riderIdx: 0, status: 'picked_up' },
        { riderIdx: 0, status: 'rider_assigned' },
        { riderIdx: 1, status: 'picked_up' },
        { riderIdx: 2, status: 'rider_assigned' },
        { riderIdx: 2, status: 'picked_up' },
        { riderIdx: 3, status: 'rider_assigned' },
        { riderIdx: 4, status: 'picked_up' },
        { riderIdx: 5, status: 'rider_assigned' },
        { riderIdx: 6, status: 'picked_up' },
        { riderIdx: 7, status: 'rider_assigned' },
        { riderIdx: 7, status: 'picked_up' },
        { riderIdx: 8, status: 'rider_assigned' },
        { riderIdx: 9, status: 'picked_up' },
        { riderIdx: 9, status: 'rider_assigned' },
      ];

      // 140 delivered orders over the past 6 hours
      for (let i = 0; i < 140; i += 1) {
        const store = storeRows[i % storeRows.length];
        const rider = riderRows[i % riderRows.length];
        const ageMinutes = 15 + Math.floor(Math.random() * 340);
        const deliveryMinutes = 8 + Math.floor(Math.random() * 22);
        const createdAt = new Date(Date.now() - ageMinutes * 60 * 1000);
        const acceptedAt = new Date(createdAt.getTime() + 40 * 1000);
        const pickedUpAt = new Date(createdAt.getTime() + 4 * 60 * 1000);
        const deliveredAt = new Date(
          Math.min(Date.now() - 60 * 1000, createdAt.getTime() + deliveryMinutes * 60 * 1000)
        );

        await client.query(
          `INSERT INTO orders (
            store_id, customer_lat, customer_lng, amount, status, rider_id,
            created_at, accepted_at, picked_up_at, delivered_at
          ) VALUES ($1, $2, $3, $4, 'delivered', $5, $6, $7, $8, $9)`,
          [
            store.id,
            jitterCoord(store.lat),
            jitterCoord(store.lng),
            randomAmount(),
            rider.id,
            createdAt,
            acceptedAt,
            pickedUpAt,
            deliveredAt,
          ]
        );
        insertedOrders += 1;
      }

      // 28 cancelled orders
      for (let i = 0; i < 28; i += 1) {
        const store = storeRows[i % storeRows.length];
        const ageMinutes = 5 + Math.floor(Math.random() * 300);
        const createdAt = new Date(Date.now() - ageMinutes * 60 * 1000);
        const cancelledAt = new Date(createdAt.getTime() + 120 * 1000);

        await client.query(
          `INSERT INTO orders (
            store_id, customer_lat, customer_lng, amount, status, rider_id,
            created_at, cancelled_at
          ) VALUES ($1, $2, $3, $4, 'cancelled', NULL, $5, $6)`,
          [
            store.id,
            jitterCoord(store.lat),
            jitterCoord(store.lng),
            randomAmount(),
            createdAt,
            cancelledAt,
          ]
        );
        insertedOrders += 1;
      }

      // 8 accepted orders awaiting free riders
      for (let i = 0; i < 8; i += 1) {
        const store = storeRows[i % storeRows.length];
        const createdAt = new Date(Date.now() - (90 + i * 15) * 1000);
        const acceptedAt = new Date(createdAt.getTime() + 20 * 1000);

        await client.query(
          `INSERT INTO orders (
            store_id, customer_lat, customer_lng, amount, status, rider_id,
            created_at, accepted_at
          ) VALUES ($1, $2, $3, $4, 'accepted', NULL, $5, $6)`,
          [
            store.id,
            jitterCoord(store.lat),
            jitterCoord(store.lng),
            randomAmount(),
            createdAt,
            acceptedAt,
          ]
        );
        insertedOrders += 1;
      }

      // 14 active rider_assigned / picked_up orders
      for (let i = 0; i < activeAssignments.length; i += 1) {
        const assignment = activeAssignments[i];
        const store = storeRows[i % storeRows.length];
        const rider = riderRows[assignment.riderIdx];
        const createdAt = new Date(Date.now() - (180 + i * 20) * 1000);
        const acceptedAt = new Date(createdAt.getTime() + 25 * 1000);
        const pickedUpAt =
          assignment.status === 'picked_up' ? new Date(acceptedAt.getTime() + 90 * 1000) : null;

        await client.query(
          `INSERT INTO orders (
            store_id, customer_lat, customer_lng, amount, status, rider_id,
            created_at, accepted_at, picked_up_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            store.id,
            jitterCoord(store.lat, 0.018),
            jitterCoord(store.lng, 0.018),
            randomAmount(),
            assignment.status,
            rider.id,
            createdAt,
            acceptedAt,
            pickedUpAt,
          ]
        );
        insertedOrders += 1;
      }

      // 10 fresh placed orders
      for (let i = 0; i < 10; i += 1) {
        const store = storeRows[i % storeRows.length];
        const createdAt = new Date(Date.now() - i * 3 * 1000);

        await client.query(
          `INSERT INTO orders (
            store_id, customer_lat, customer_lng, amount, status, rider_id, created_at
          ) VALUES ($1, $2, $3, $4, 'placed', NULL, $5)`,
          [
            store.id,
            jitterCoord(store.lat, 0.02),
            jitterCoord(store.lng, 0.02),
            randomAmount(),
            createdAt,
          ]
        );
        insertedOrders += 1;
      }
    }

    // Recompute rider is_available strictly from active orders (< 2)
    await client.query(
      `UPDATE riders r
       SET is_available = (
         SELECT COUNT(*) < 2
         FROM orders o
         WHERE o.rider_id = r.id
           AND o.status IN ('rider_assigned', 'picked_up')
       )`
    );

    await client.query('COMMIT');

    console.log('\n=======================================================');
    console.log(' Delivery Management Console - Seed Completed');
    console.log('=======================================================');
    console.log(` Mode           : ${reset ? 'RESET + SEED' : 'IDEMPOTENT SEED'}`);
    console.log(` Stores         : ${storeRows.length} (Nagpur city hubs)`);
    console.log(` Riders         : ${riderRows.length}`);
    console.log(
      ` Orders         : ${
        insertedOrders > 0
          ? `${insertedOrders} created`
          : `${countRes.rows[0].total} already present (skipped; pass --reset to recreate)`
      }`
    );
    console.log('-------------------------------------------------------');
    console.log(' Demo Admin Login:');
    console.log(`   Email    : ${ADMIN_EMAIL}`);
    console.log(`   Password : ${ADMIN_PASS}`);
    console.log('-------------------------------------------------------');
    console.log(` Demo Rider Logins (Password for all: ${RIDER_PASS}):`);
    RIDERS.forEach((r, idx) => {
      console.log(`   Rider #${idx + 1} : ${r.email} (${r.name})`);
    });
    console.log('=======================================================\n');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Seed failed:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) {
  const reset = process.argv.includes('--reset');
  seed({ reset });
}

module.exports = { seed };
