require('dotenv').config();

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parsePositiveFloat = (value, fallback) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret && nodeEnv === 'production') {
  throw new Error('FATAL: JWT_SECRET environment variable must be set in production.');
}

const config = {
  port: parsePositiveInt(process.env.PORT, 5000),
  nodeEnv,
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/delivery_console',
  dbSsl: process.env.DB_SSL === 'true',
  // Fallback only for local dev/test when .env is omitted; never used in production
  jwtSecret: jwtSecret || 'local-dev-only-jwt-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',
  autoCancelSeconds: parsePositiveInt(process.env.AUTO_CANCEL_SECONDS, 120),
  autoCancelIntervalMs: parsePositiveInt(process.env.AUTO_CANCEL_INTERVAL_MS, 5000),
  simulationIntervalMs: parsePositiveInt(process.env.SIMULATION_INTERVAL_MS, 1000),
  riderStepKm: parsePositiveFloat(process.env.RIDER_STEP_KM, 0.25),
  persistPositionEveryTicks: parsePositiveInt(process.env.PERSIST_POSITION_EVERY_TICKS, 2),
};

module.exports = config;
