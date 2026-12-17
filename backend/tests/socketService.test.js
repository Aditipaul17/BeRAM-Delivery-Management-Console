const jwt = require('jsonwebtoken');
const config = require('../src/config/env');
const {
  getAllowedSocketOrigins,
  authenticateSocketHandshake,
  registerSocketConnection,
  setIOForTest,
  emitOrderEvent,
  emitRiderPosition,
  emitRiderUpdated,
} = require('../src/services/socket.service');

describe('Phase 5: Socket.IO JWT Handshake, Rooms & Scoped Emissions', () => {
  const adminToken = jwt.sign(
    { id: 1, role: 'ADMIN', riderId: null },
    config.jwtSecret
  );
  const rider1Token = jwt.sign(
    { id: 2, role: 'RIDER', riderId: 1 },
    config.jwtSecret
  );
  const riderWithoutIdToken = jwt.sign(
    { id: 3, role: 'RIDER', riderId: null },
    config.jwtSecret
  );

  afterEach(() => {
    setIOForTest(null);
  });

  test('restricts allowed Socket.IO CORS origins from FRONTEND_URL', () => {
    const origins = getAllowedSocketOrigins();
    expect(origins).toEqual([config.frontendUrl]);
    expect(origins).not.toContain('*');
  });

  test('rejects Socket.IO handshake without token or with invalid token', () => {
    const noTokenNext = jest.fn();
    authenticateSocketHandshake({ handshake: { auth: {}, headers: {} } }, noTokenNext);
    expect(noTokenNext.mock.calls[0][0]).toBeInstanceOf(Error);

    const badTokenNext = jest.fn();
    authenticateSocketHandshake(
      { handshake: { auth: { token: 'bad.jwt.value' }, headers: {} } },
      badTokenNext
    );
    expect(badTokenNext.mock.calls[0][0]).toBeInstanceOf(Error);

    const missingRiderIdNext = jest.fn();
    authenticateSocketHandshake(
      { handshake: { auth: { token: riderWithoutIdToken }, headers: {} } },
      missingRiderIdNext
    );
    expect(missingRiderIdNext.mock.calls[0][0]).toBeInstanceOf(Error);
  });

  test('authenticates valid ADMIN and RIDER handshakes and joins isolated rooms', () => {
    const adminSocket = {
      handshake: { auth: { token: adminToken }, headers: {} },
      join: jest.fn(),
    };
    const adminNext = jest.fn();
    authenticateSocketHandshake(adminSocket, adminNext);
    expect(adminNext).toHaveBeenCalledWith();
    registerSocketConnection(adminSocket);
    expect(adminSocket.join).toHaveBeenCalledTimes(1);
    expect(adminSocket.join).toHaveBeenCalledWith('admins');

    const riderSocket = {
      handshake: { auth: {}, headers: { authorization: `Bearer ${rider1Token}` } },
      join: jest.fn(),
    };
    const riderNext = jest.fn();
    authenticateSocketHandshake(riderSocket, riderNext);
    expect(riderNext).toHaveBeenCalledWith();
    registerSocketConnection(riderSocket);
    expect(riderSocket.join).toHaveBeenCalledTimes(1);
    expect(riderSocket.join).toHaveBeenCalledWith('rider:1');
  });

  test('emits order and rider updates only to admins and the owning rider room', () => {
    const roomEmits = [];
    const mockIo = {
      to(room) {
        return {
          emit(event, payload) {
            roomEmits.push({ room, event, payload });
          },
        };
      },
    };
    setIOForTest(mockIo);

    emitOrderEvent('order:updated', { id: 99, status: 'rider_assigned', rider_id: 4 });
    expect(roomEmits).toEqual([
      { room: 'admins', event: 'order:updated', payload: { id: 99, status: 'rider_assigned', rider_id: 4 } },
      { room: 'rider:4', event: 'order:updated', payload: { id: 99, status: 'rider_assigned', rider_id: 4 } },
    ]);

    roomEmits.length = 0;
    emitOrderEvent('order:created', { id: 100, status: 'placed', rider_id: null });
    expect(roomEmits).toEqual([
      { room: 'admins', event: 'order:created', payload: { id: 100, status: 'placed', rider_id: null } },
    ]);

    roomEmits.length = 0;
    emitRiderPosition({ id: 4, lat: 21.14, lng: 79.08 });
    emitRiderUpdated({ id: 4, is_available: true });
    expect(roomEmits.map((e) => `${e.room}:${e.event}`)).toEqual([
      'admins:rider:location',
      'rider:4:rider:location',
      'admins:rider:updated',
      'rider:4:rider:updated',
    ]);
  });
});
