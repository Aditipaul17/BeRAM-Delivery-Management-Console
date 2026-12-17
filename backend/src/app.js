const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const config = require('./config/env');
const { authRouter } = require('./routes/auth.routes');
const ordersRoutes = require('./routes/orders.routes');
const ridersRoutes = require('./routes/riders.routes');
const riderSelfRoutes = require('./routes/riderSelf.routes');
const storesRoutes = require('./routes/stores.routes');
const statsRoutes = require('./routes/stats.routes');
const { authenticate } = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

// Trust reverse proxy headers (Render / Nginx) so express-rate-limit tracks real client IPs
app.set('trust proxy', 1);

// Security HTTP headers
app.use(helmet());

// Restrict CORS strictly to configured FRONTEND_URL origin(s)
const allowedOrigins = config.frontendUrl
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Allow non-browser clients (curl, server-to-server, smoke tests) with no Origin header
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
  })
);

app.use(express.json({ limit: '100kb' }));

// Keep-alive health check for Render cold-start pinging
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Auth routes: POST /auth/login is public (rate-limited + Zod-validated); GET /auth/me requires JWT
app.use('/auth', authRouter);

// Every /api/* route requires a valid JWT and server-side role/ownership enforcement
app.use('/api', authenticate);
app.use('/api/orders', ordersRoutes);
app.use('/api/riders', ridersRoutes);
app.use('/api/rider', riderSelfRoutes);
app.use('/api/stores', storesRoutes);
app.use('/api/stats', statsRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
