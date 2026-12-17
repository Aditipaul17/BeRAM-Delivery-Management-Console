const fs = require('fs');
const path = require('path');

describe('Phase 1: Database Schema & Migration SQL', () => {
  const schemaSql = fs.readFileSync(
    path.join(__dirname, '../src/db/schema.sql'),
    'utf8'
  );

  test('defines users, stores, riders, and orders tables with required columns', () => {
    expect(schemaSql).toMatch(/CREATE TABLE IF NOT EXISTS users/i);
    expect(schemaSql).toMatch(/password_hash/i);
    expect(schemaSql).toMatch(/role.*ADMIN.*RIDER/i);

    expect(schemaSql).toMatch(/CREATE TABLE IF NOT EXISTS stores/i);
    expect(schemaSql).toMatch(/CREATE TABLE IF NOT EXISTS riders/i);
    expect(schemaSql).toMatch(/is_available/i);

    expect(schemaSql).toMatch(/CREATE TABLE IF NOT EXISTS orders/i);
    expect(schemaSql).toMatch(/accepted_at/i);
    expect(schemaSql).toMatch(/picked_up_at/i);
    expect(schemaSql).toMatch(/delivered_at/i);
    expect(schemaSql).toMatch(/cancelled_at/i);
  });

  test('defines indexes on orders(status), orders(rider_id), and orders(created_at)', () => {
    expect(schemaSql).toMatch(/CREATE INDEX IF NOT EXISTS idx_orders_status ON orders\(status\)/i);
    expect(schemaSql).toMatch(/CREATE INDEX IF NOT EXISTS idx_orders_rider_id ON orders\(rider_id\)/i);
    expect(schemaSql).toMatch(/CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders\(created_at/i);
  });
});
