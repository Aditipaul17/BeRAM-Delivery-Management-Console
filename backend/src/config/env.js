require('dotenv').config();

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const parsePositiveFloat = (value, fallback) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const config = {
  port: parsePositiveInt(process.env.PORT, 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/delivery_console',
  dbSsl: process.env.DB_SSL === 'true',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  corsOrigin: process.env.CORS_ORIGIN || '*',
  autoCancelSeconds: parsePositiveInt(process.env.AUTO_CANCEL_SECONDS, 120),
  autoCancelIntervalMs: parsePositiveInt(process.env.AUTO_CANCEL_INTERVAL_MS, 5000),
  simulationIntervalMs: parsePositiveInt(process.env.SIMULATION_INTERVAL_MS, 1000),
  riderStepKm: parsePositiveFloat(process.env.RIDER_STEP_KM, 0.25),
};

module.exports = config;
