const { Pool } = require('pg');
const config = require('./env');

// Enable SSL automatically when DB_SSL=true or when connecting to Render / sslmode=require
const shouldUseSsl =
  config.dbSsl ||
  /sslmode=require/i.test(config.databaseUrl) ||
  /render\.com/i.test(config.databaseUrl);

const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl: shouldUseSsl ? { rejectUnauthorized: false } : false,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error:', err);
});

async function query(text, params) {
  return pool.query(text, params);
}

/**
 * Executes a callback inside a single PostgreSQL ACID transaction.
 * Automatically commits on success and rolls back on any thrown error.
 */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('Transaction rollback failed:', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  query,
  withTransaction,
};
