const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const config = require('../config/env');

let io = null;

function getAllowedSocketOrigins() {
  return config.frontendUrl
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

/**
 * Socket.IO JWT handshake middleware.
 * Rejects unauthenticated or tampered handshakes before any socket joins a room.
 */
function authenticateSocketHandshake(socket, next) {
  try {
    const authToken = socket.handshake?.auth?.token;
    const headerAuth = socket.handshake?.headers?.authorization;
    const bearerToken =
      typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')
        ? headerAuth.slice(7).trim()
        : null;

    const token = authToken || bearerToken;
    if (!token) {
      return next(new Error('Authentication token required'));
    }

    const payload = jwt.verify(token, config.jwtSecret);
    if (!payload || !['ADMIN', 'RIDER'].includes(payload.role)) {
      return next(new Error('Invalid user role'));
    }
    if (payload.role === 'RIDER' && !payload.riderId) {
      return next(new Error('Rider ID missing from token'));
    }

    socket.user = payload;
    return next();
  } catch (_err) {
    return next(new Error('Invalid authentication token'));
  }
}

/**
 * Assigns connected sockets strictly by verified JWT role:
 *  - ADMIN -> joins 'admins' room
 *  - RIDER -> joins ONLY 'rider:<riderId>' room
 */
function registerSocketConnection(socket) {
  if (socket.user?.role === 'ADMIN') {
    socket.join('admins');
  } else if (socket.user?.role === 'RIDER' && socket.user?.riderId) {
    socket.join(`rider:${socket.user.riderId}`);
  }
}

function initSocket(httpServer) {
  const allowedOrigins = getAllowedSocketOrigins();

  io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Socket CORS blocked for origin: ${origin}`));
      },
      methods: ['GET', 'POST', 'PATCH'],
      credentials: true,
    },
  });

  io.use(authenticateSocketHandshake);
  io.on('connection', registerSocketConnection);

  return io;
}

function getIO() {
  return io;
}

function setIOForTest(mockIo) {
  io = mockIo;
}

function emitOrderEvent(eventName, order) {
  if (!io || !order) return;
  io.to('admins').emit(eventName, order);
  if (order.rider_id) {
    io.to(`rider:${order.rider_id}`).emit(eventName, order);
  }
}

function emitRiderPosition(riderPayload) {
  if (!io || !riderPayload) return;
  io.to('admins').emit('rider:location', riderPayload);
  io.to(`rider:${riderPayload.id}`).emit('rider:location', riderPayload);
}

function emitRiderUpdated(riderPayload) {
  if (!io || !riderPayload) return;
  io.to('admins').emit('rider:updated', riderPayload);
  io.to(`rider:${riderPayload.id}`).emit('rider:updated', riderPayload);
}

module.exports = {
  getAllowedSocketOrigins,
  authenticateSocketHandshake,
  registerSocketConnection,
  initSocket,
  getIO,
  setIOForTest,
  emitOrderEvent,
  emitRiderPosition,
  emitRiderUpdated,
};
