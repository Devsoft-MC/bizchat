import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env.js';
import { linkAccounts } from '../lib/account-links.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError } from '../lib/errors.js';
import { normalizeMobileNumber } from '../lib/phone-number.js';
import { authenticate, findActiveSession, verifyToken } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(80).optional(),
  mobileNumber: z.string().trim().min(6).max(30).optional(),
  password: z.string().min(8).max(128)
}).refine((input) => Boolean(input.identifier || input.mobileNumber), {
  message: 'Username or mobile number is required',
  path: ['identifier']
});

const companySelectionSchema = z.object({
  selectionToken: z.string().min(1),
  companyId: z.string().uuid()
});

const switchCompanySchema = z.object({
  companyId: z.string().uuid().transform((id) => id.toLowerCase()),
  password: z.string().min(1).max(128).optional()
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false
});

const linkAccountSchema = z.object({
  otherToken: z.string().min(1).max(4096)
});

const switchLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: (request) => request.body.companyId === request.auth.companyId
});

function publicUser(user) {
  const { password_hash: _passwordHash, account_link_id: _accountLinkId, ...safeUser } = user;
  return safeUser;
}

async function createSession(db, user) {
  await db.query('UPDATE users SET last_login_at = now(), updated_at = now() WHERE id = $1', [user.id]);
  const token = jwt.sign(
    { sub: user.id, companyId: user.company_id, role: user.role },
    env.JWT_SECRET,
    { algorithm: 'HS256', expiresIn: env.JWT_EXPIRES_IN }
  );
  return { token, tokenType: 'Bearer', expiresIn: env.JWT_EXPIRES_IN, user: publicUser(user) };
}

export function createAuthRouter(db) {
  const router = Router();

  router.post('/login', loginLimiter, validate(loginSchema), asyncHandler(async (request, response) => {
    const { password } = request.body;
    const identifier = request.body.identifier ?? request.body.mobileNumber;
    const isMobileLogin = Boolean(request.body.mobileNumber) || identifier.startsWith('+') || identifier.startsWith('00');
    const normalizedIdentifier = isMobileLogin
      ? normalizeMobileNumber(identifier)
      : identifier.toLowerCase();
    const result = await db.query(
      `SELECT u.*, c.name AS company_name, c.slug AS company_slug, c.status AS company_status,
              (c.settings->'studioEnabled' IS NOT DISTINCT FROM 'true'::jsonb) AS studio_enabled
       FROM users u
       JOIN companies c ON c.id = u.company_id
       WHERE (($2 = true AND u.mobile_number = $1) OR ($2 = false AND u.username = $1))
       ORDER BY c.name`,
      [normalizedIdentifier, isMobileLogin]
    );
    const passwordChecks = await Promise.all(
      result.rows.map((user) => bcrypt.compare(password, user.password_hash))
    );
    const matchingUsers = result.rows.filter((_user, index) => passwordChecks[index]);
    const activeUsers = matchingUsers.filter((user) => user.status === 'active' && user.company_status === 'active');

    if (!matchingUsers.length) {
      throw new AppError(401, 'invalid_credentials', 'Invalid username/mobile number or password');
    }
    if (!activeUsers.length) {
      throw new AppError(403, 'account_inactive', 'The user or company account is not active');
    }

    if (activeUsers.length === 1) {
      response.json({ requiresCompanySelection: false, ...(await createSession(db, activeUsers[0])) });
      return;
    }

    // One mobile number and one password opened all of these accounts. Usernames are
    // only unique within a company, so a shared username is not treated as one person.
    if (isMobileLogin) await linkAccounts(db, activeUsers.map((user) => user.id));

    const choices = activeUsers.map((user) => ({ userId: user.id, companyId: user.company_id }));
    const selectionToken = jwt.sign(
      { purpose: 'company_selection', choices },
      env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '5m' }
    );
    response.json({
      requiresCompanySelection: true,
      selectionToken,
      expiresIn: '5m',
      companies: activeUsers.map((user) => ({
        id: user.company_id,
        name: user.company_name,
        slug: user.company_slug,
        role: user.role,
        studioEnabled: Boolean(user.studio_enabled)
      }))
    });
  }));

  router.post('/select-company', loginLimiter, validate(companySelectionSchema), asyncHandler(async (request, response) => {
    let selection;
    try {
      selection = jwt.verify(request.body.selectionToken, env.JWT_SECRET, { algorithms: ['HS256'] });
    } catch {
      throw new AppError(401, 'invalid_selection_token', 'The company selection has expired. Sign in again.');
    }
    if (!selection || typeof selection === 'string' || selection.purpose !== 'company_selection' || !Array.isArray(selection.choices)) {
      throw new AppError(401, 'invalid_selection_token', 'The company selection is invalid. Sign in again.');
    }
    const choice = selection.choices.find((item) => item?.companyId === request.body.companyId);
    if (!choice?.userId) {
      throw new AppError(403, 'company_not_available', 'This company is not available for the authenticated account.');
    }
    const result = await db.query(
      `SELECT u.*, c.name AS company_name, c.slug AS company_slug, c.status AS company_status
       FROM users u
       JOIN companies c ON c.id = u.company_id
       WHERE u.id = $1 AND u.company_id = $2`,
      [choice.userId, choice.companyId]
    );
    const user = result.rows[0];
    if (!user || user.status !== 'active' || user.company_status !== 'active') {
      throw new AppError(403, 'account_inactive', 'The user or company account is not active');
    }
    response.json(await createSession(db, user));
  }));

  router.post('/switch-company', validate(switchCompanySchema), authenticate(db), switchLimiter, asyncHandler(async (request, response) => {
    const { companyId, password } = request.body;
    // Installed apps also call this when a notification belongs to the current company.
    const sameCompany = companyId === request.auth.companyId;
    if (!sameCompany && !password) {
      throw new AppError(400, 'password_required', 'Enter your password for the organization you want to open.');
    }
    const result = await db.query(
      `WITH source_user AS (
         SELECT id, mobile_number, email, account_link_id
         FROM users
         WHERE id = $1 AND company_id = $2 AND status = 'active'
       )
       SELECT target.*, c.name AS company_name, c.slug AS company_slug, c.status AS company_status
       FROM source_user source
       JOIN users target
         ON target.company_id = $3
        AND target.status = 'active'
        AND (
          target.id = source.id
          OR target.account_link_id = source.account_link_id
          OR (source.mobile_number IS NOT NULL AND target.mobile_number = source.mobile_number)
          OR (source.email IS NOT NULL AND target.email = source.email)
        )
       JOIN companies c ON c.id = target.company_id
       WHERE c.status = 'active'
       ORDER BY (target.mobile_number = source.mobile_number) DESC NULLS LAST, target.id
       LIMIT 10`,
      [request.auth.sub, request.auth.companyId, companyId]
    );
    // Administrators type in mobile numbers and emails, so a match does not prove
    // who owns the target account. Only its password does.
    let user;
    for (const candidate of result.rows) {
      const allowed = sameCompany
        ? candidate.id === request.auth.sub
        : await bcrypt.compare(password, candidate.password_hash);
      if (allowed) {
        user = candidate;
        break;
      }
    }
    if (!user) {
      throw new AppError(403, 'company_not_available', 'The password is incorrect, or this organization is not linked to your account.');
    }
    if (!sameCompany) await linkAccounts(db, [request.auth.sub, user.id]);
    response.json(await createSession(db, user));
  }));

  // Used after signing in to a second organization while still signed in to the first.
  router.post('/link-account', validate(linkAccountSchema), authenticate(db), asyncHandler(async (request, response) => {
    const other = await findActiveSession(db, verifyToken(request.body.otherToken));
    if (!other) throw new AppError(403, 'account_inactive', 'The other account is not active');
    // Colleagues can share a computer, so two sessions must also share contact details.
    const { rows } = await db.query(
      `SELECT 1 FROM users a JOIN users b ON b.id = $2 AND b.id <> a.id
       WHERE a.id = $1 AND (a.mobile_number = b.mobile_number OR a.email = b.email)`,
      [request.auth.sub, other.sub]
    );
    if (rows.length) await linkAccounts(db, [request.auth.sub, other.sub]);
    response.json({ linked: rows.length > 0 });
  }));

  router.get('/me', authenticate(db), asyncHandler(async (request, response) => {
    const result = await db.query(
      `SELECT id, company_id, first_name, last_name, employee_code, job_title,
              mobile_number, username, country_code, timezone, email, role, profile_photo_url, status, last_login_at
       FROM users WHERE id = $1 AND company_id = $2`,
      [request.auth.sub, request.auth.companyId]
    );
    if (!result.rows[0]) throw new AppError(401, 'user_not_found', 'Authenticated user no longer exists');
    response.json({ user: result.rows[0] });
  }));

  return router;
}
