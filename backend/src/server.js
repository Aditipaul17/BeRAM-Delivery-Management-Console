const http = require('http');
const app = require('./app');
const config = require('./config/env');
const { pool } = require('./config/db');
const { initDb } = require('./db/init');
const { initSocket } = require('./services/socket.service');
const { startAutoCancelJob, stopAutoCancelJob } = require('./jobs/autoCancel.job');
const { startRiderSimulationJob, stopRiderSimulationJob } = require('./jobs/riderSimulation.job');

async function startServer() {
  await initDb();
  console.log('[db] PostgreSQL schema verified');

  const httpServer = http.createServer(app);
  initSocket(httpServer);

  startAutoCancelJob();
  startRiderSimulationJob();
  console.log(
    `[jobs] Auto-cancel (${config.autoCancelIntervalMs}ms) & Rider simulation (${config.simulationIntervalMs}ms) started`
  );

  httpServer.listen(config.port, () => {
    console.log(`[server] Delivery Management Console API listening on port ${config.port}`);
  });

  const shutdown = async (signal) => {
    console.log(`[server] Received ${signal}, shutting down gracefully...`);
    stopAutoCancelJob();
    await stopRiderSimulationJob();
    httpServer.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
