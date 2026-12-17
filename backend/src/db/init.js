const fs = require('fs');
const path = require('path');
const db = require('../config/db');

/**
 * Applies schema.sql idempotently (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS).
 * Safe to invoke on server boot, in the seed script, or directly via `npm run migrate`.
 */
async function initDb() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await db.query(sql);
}

if (require.main === module) {
  initDb()
    .then(() => {
      console.log('[migrate] Database schema applied successfully.');
      return db.pool.end();
    })
    .catch((err) => {
      console.error('[migrate] Failed to apply schema:', err);
      process.exit(1);
    });
}

module.exports = { initDb };
