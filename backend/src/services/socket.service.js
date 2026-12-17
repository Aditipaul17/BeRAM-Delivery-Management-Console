const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const config = require('../config/env');

let io = null;

function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: config.corsOrigin === '*' ? '*' : config.corsOrigin.split(','),
      methods: ['GET', 'POST', 'PATCH'],
    },
  });

  io.use((socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '');
      if (!token) {
        return next(new Error('Authentication token required'));
      }
      const payload = jwt.verify(token, config.jwtSecret);
      socket.user = payload;
      return next();
    } catch (err) {
      return next(new Error('Invalid authentication token'));
    }
  });

  io.on('connection', (socket) => {
    if (socket.user?.role === 'ADMIN') {
      socket.join('admins');
    } else if (socket.user?.role === 'RIDER' && socket.user?.riderId) {
      socket.join(`rider:${socket.user.riderId}`);
    }
  });

  return io;
}

function getIO() {
  return io;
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
  initSocket,
  getIO,
  emitOrderEvent,
  emitRiderPosition,
  emitRiderUpdated,
};
