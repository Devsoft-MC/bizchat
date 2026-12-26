import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { findActiveSession } from '../middleware/auth.js';

const DISCONNECT_GRACE_MS = 25_000;

export function createRealtimeServer(httpServer, db) {
  const io = new Server(httpServer, {
    path: env.SOCKET_IO_PATH,
    cors: { origin: env.CORS_ORIGIN === '*' ? true : env.CORS_ORIGIN.split(',') }
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
      socket.auth = db ? await findActiveSession(db, claims) : claims;
      if (!socket.auth) throw new Error('Session revoked');
      next();
    } catch {
      next(new Error('authentication_required'));
    }
  });

  const userSockets = new Map();
  const offlineTimers = new Map();

  async function setPresence(userId, companyId, isOnline) {
    const result = await db?.query(
      `UPDATE users
       SET is_online = $1,
           last_seen_at = CASE WHEN $1 THEN last_seen_at ELSE now() END,
           updated_at = now()
       WHERE id = $2 AND company_id = $3
       RETURNING last_seen_at`,
      [isOnline, userId, companyId]
    );
    const lastSeenAt = result?.rows?.[0]?.last_seen_at ?? null;
    io.to(`company:${companyId}`).emit('presence:update', { userId, isOnline, lastSeenAt });
  }

  if (db) {
    db.query(
      `UPDATE users
       SET is_online = false,
           last_seen_at = now(),
           updated_at = now()
       WHERE is_online = true`
    ).catch((error) => {
      console.warn('Stale user presence could not be cleared', error);
    });
  }

  io.on('connection', (socket) => {
    socket.join(`user:${socket.auth.sub}`);
    socket.join(`company:${socket.auth.companyId}`);

    const userId = socket.auth.sub;
    const companyId = socket.auth.companyId;
    const pendingOffline = offlineTimers.get(userId);
    if (pendingOffline) clearTimeout(pendingOffline);
    offlineTimers.delete(userId);

    const sockets = userSockets.get(userId) ?? new Set();
    const wasOffline = sockets.size === 0;
    sockets.add(socket.id);
    userSockets.set(userId, sockets);
    if (wasOffline) setPresence(userId, companyId, true).catch((error) => console.warn('User presence could not be updated', error));

    socket.on('disconnect', () => {
      const activeSockets = userSockets.get(userId);
      activeSockets?.delete(socket.id);
      if (activeSockets?.size) return;
      userSockets.delete(userId);
      const timer = setTimeout(() => {
        offlineTimers.delete(userId);
        if (userSockets.has(userId)) return;
        setPresence(userId, companyId, false).catch((error) => console.warn('User presence could not be updated', error));
      }, DISCONNECT_GRACE_MS);
      timer.unref();
      offlineTimers.set(userId, timer);
    });
  });

  return io;
}
