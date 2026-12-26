import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError } from '../lib/errors.js';

// Tokens outlive suspensions and role changes, so the current account decides access.
export async function findActiveSession(db, claims) {
  const { rows: [account] } = await db.query(
    `SELECT u.role
     FROM users u JOIN companies c ON c.id = u.company_id
     WHERE u.id = $1 AND u.company_id = $2 AND u.status = 'active' AND c.status = 'active'`,
    [claims.sub, claims.companyId]
  );
  return account ? { ...claims, role: account.role } : null;
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw new AppError(401, 'invalid_token', 'The access token is invalid or expired');
  }
}

export function authenticate(db) {
  return asyncHandler(async (request, _response, next) => {
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new AppError(401, 'authentication_required', 'A valid bearer token is required');
    }

    request.auth = await findActiveSession(db, verifyToken(token));
    if (!request.auth) throw new AppError(401, 'session_revoked', 'This account is no longer active. Sign in again.');
    next();
  });
}

export function disconnectUser(request, userId) {
  request.app.get('io')?.in(`user:${userId}`).disconnectSockets(true);
}

export function authorize(...roles) {
  return (request, _response, next) => {
    if (!roles.includes(request.auth.role)) {
      return next(new AppError(403, 'forbidden', 'You do not have permission to perform this action'));
    }
    return next();
  };
}
