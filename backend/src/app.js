const express = require('express');
const cors = require('cors');
const config = require('./config/env');
const { authRouter, handleLogin } = require('./routes/auth.routes');
const ordersRoutes = require('./routes/orders.routes');
const ridersRoutes = require('./routes/riders.routes');
const riderSelfRoutes = require('./routes/riderSelf.routes');
const storesRoutes = require('./routes/stores.routes');
const statsRoutes = require('./routes/stats.routes');
const { authenticate } = require('./middleware/auth');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.use(
  cors({
    origin: config.corsOrigin === '*' ? '*' : config.corsOrigin.split(','),
    credentials: true,
  })
);
app.use(express.json());

// Health check for container/Render readiness
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Public login endpoints (/login and /api/login)
app.post('/api/login', handleLogin);
app.use('/', authRouter);

// Protected API routes (all require valid JWT)
app.use('/api', authenticate);
app.use('/api/orders', ordersRoutes);
app.use('/api/riders', ridersRoutes);
app.use('/api/rider', riderSelfRoutes);
app.use('/api/stores', storesRoutes);
app.use('/api/stats', statsRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
