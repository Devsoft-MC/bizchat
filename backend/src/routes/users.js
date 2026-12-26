import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { normalizeMobileNumber } from '../lib/phone-number.js';
import { authenticate, authorize, disconnectUser } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const MAX_PROFILE_PHOTO_BYTES = 3 * 1024 * 1024;
const profilePhotoDirectory = process.env.PROFILE_PHOTO_DIR || path.resolve(process.cwd(), 'uploads/profile-photos');
const profilePhotoMimeTypes = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp']
]);

async function parseProfilePhoto(request) {
  const contentType = request.headers['content-type'] || '';
  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!boundaryMatch) throw new AppError(400, 'invalid_upload', 'Choose a profile photo to upload');
  const boundary = boundaryMatch[1] || boundaryMatch[2];
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_PROFILE_PHOTO_BYTES + 64 * 1024) throw new AppError(413, 'file_too_large', 'Profile photos must be 3 MB or smaller');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'));
  if (headerEnd < 0) throw new AppError(400, 'invalid_upload', 'The profile photo could not be read');
  const headers = body.subarray(0, headerEnd).toString('utf8');
  const mimeType = (headers.match(/content-type:\s*([^\r\n]+)/i)?.[1] || '').trim().toLowerCase();
  const extension = profilePhotoMimeTypes.get(mimeType);
  const fileStart = headerEnd + 4;
  const fileEnd = body.indexOf(Buffer.from(`\r\n--${boundary}`), fileStart);
  if (!extension || fileEnd < fileStart) throw new AppError(400, 'unsupported_file_type', 'Choose a JPG, PNG, or WebP image');
  const data = body.subarray(fileStart, fileEnd);
  if (!data.length) throw new AppError(400, 'empty_file', 'The selected profile photo is empty');
  if (data.length > MAX_PROFILE_PHOTO_BYTES) throw new AppError(413, 'file_too_large', 'Profile photos must be 3 MB or smaller');
  return { data, extension, mimeType };
}

const userFieldsSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).optional(),
  employeeCode: z.string().trim().max(50).optional(),
  jobTitle: z.string().trim().max(150).optional(),
  mobileNumber: z.string().trim().min(6).max(30).optional(),
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/).transform((value) => value.toLowerCase()).optional(),
  countryCode: z.string().trim().length(2).toUpperCase().optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  email: z.string().email().max(255).optional(),
  password: z.string().min(8).max(128),
  role: z.enum(['company_admin', 'user']).default('user'),
  departmentIds: z.array(z.string().uuid()).max(20).default([])
});

const createSchema = userFieldsSchema.refine((input) => Boolean(input.mobileNumber) !== Boolean(input.username), {
  message: 'Choose either a mobile number or a username',
  path: ['mobileNumber']
});

const updateSchema = userFieldsSchema.omit({ password: true, username: true }).partial().extend({
  countryCode: z.union([z.literal(''), z.string().trim().length(2).toUpperCase()]).optional(),
  timezone: z.union([z.literal(''), z.string().trim().min(1).max(100)]).optional(),
  email: z.union([z.literal(''), z.string().email().max(255)]).optional(),
  departmentIds: z.array(z.string().uuid()).max(20).optional()
});

const passwordSchema = z.object({
  newPassword: z.string().min(8).max(128)
});

async function replaceUserDepartments(client, companyId, userId, departmentIds) {
  for (const departmentId of departmentIds) {
    const department = await client.query(
      'SELECT id FROM departments WHERE id = $1 AND company_id = $2 AND status = $3',
      [departmentId, companyId, 'active']
    );
    if (!department.rows[0]) throw new AppError(400, 'invalid_department', 'A selected department is invalid');
  }

  await client.query('DELETE FROM user_departments WHERE user_id = $1', [userId]);
  for (const departmentId of departmentIds) {
    await client.query(
      'INSERT INTO user_departments (user_id, department_id) VALUES ($1, $2)',
      [userId, departmentId]
    );
  }
}

export function createUsersRouter(db) {
  const router = Router();
  router.use(authenticate(db));

  router.post('/me/photo', asyncHandler(async (request, response) => {
    const currentResult = await db.query(
      'SELECT id, profile_photo_url FROM users WHERE id = $1 AND company_id = $2 AND status = $3',
      [request.auth.sub, request.auth.companyId, 'active']
    );
    const currentUser = currentResult.rows[0];
    if (!currentUser) throw notFound('User not found');
    const upload = await parseProfilePhoto(request);
    await mkdir(profilePhotoDirectory, { recursive: true });
    const storedName = `${request.auth.companyId}-${request.auth.sub}-${randomUUID()}${upload.extension}`;
    const storedPath = path.join(profilePhotoDirectory, storedName);
    const profilePhotoUrl = `/users/${request.auth.sub}/photo/${storedName}`;
    await writeFile(storedPath, upload.data, { flag: 'wx' });
    try {
      const result = await db.query(
        `UPDATE users SET profile_photo_url = $1, updated_at = now()
         WHERE id = $2 AND company_id = $3
         RETURNING id, profile_photo_url, updated_at`,
        [profilePhotoUrl, request.auth.sub, request.auth.companyId]
      );
      if (currentUser.profile_photo_url) {
        await unlink(path.join(profilePhotoDirectory, path.basename(currentUser.profile_photo_url))).catch(() => {});
      }
      response.json({ user: result.rows[0] });
    } catch (error) {
      await unlink(storedPath).catch(() => {});
      throw error;
    }
  }));

  router.delete('/me/photo', asyncHandler(async (request, response) => {
    const { sub, companyId } = request.auth;
    const { rows: [user] } = await db.query(
      `WITH previous AS (
         SELECT id, profile_photo_url FROM users WHERE id = $1 AND company_id = $2 AND status = 'active' FOR UPDATE
       )
       UPDATE users u SET profile_photo_url = NULL, updated_at = now()
       FROM previous WHERE u.id = previous.id
       RETURNING u.id, previous.profile_photo_url AS previous_photo`,
      [sub, companyId]
    );
    if (!user) throw notFound('User not found');
    const name = path.basename(user.previous_photo ?? '');
    if (user.previous_photo === `/users/${sub}/photo/${name}` && name.startsWith(`${companyId}-${sub}-`)) {
      await unlink(path.join(profilePhotoDirectory, name)).catch(() => {});
    }
    response.json({ user: { id: user.id, profile_photo_url: null } });
  }));

  router.get('/:id/photo/:fileName', validate(z.object({ id: z.string().uuid(), fileName: z.string().min(1).max(255) }), 'params'), asyncHandler(async (request, response) => {
    const expectedUrl = `/users/${request.params.id}/photo/${path.basename(request.params.fileName)}`;
    const result = await db.query(
      'SELECT profile_photo_url FROM users WHERE id = $1 AND company_id = $2 AND status = $3',
      [request.params.id, request.auth.companyId, 'active']
    );
    if (!result.rows[0] || result.rows[0].profile_photo_url !== expectedUrl) throw notFound('Profile photo not found');
    const extension = path.extname(request.params.fileName).toLowerCase();
    const mimeType = extension === '.png' ? 'image/png' : extension === '.webp' ? 'image/webp' : 'image/jpeg';
    const data = await readFile(path.join(profilePhotoDirectory, path.basename(request.params.fileName))).catch(() => null);
    if (!data) throw notFound('Profile photo not found');
    response.set({ 'Content-Type': mimeType, 'Cache-Control': 'private, max-age=86400', 'Content-Length': String(data.length) });
    response.send(data);
  }));

  router.get('/directory', asyncHandler(async (request, response) => {
    const result = await db.query(
      `SELECT u.id, u.first_name, u.last_name, u.job_title, u.profile_photo_url,
              u.is_online, COALESCE(u.last_seen_at, u.last_login_at) AS last_seen_at,
              COALESCE(array_agg(d.name ORDER BY d.name)
                FILTER (WHERE d.id IS NOT NULL), '{}') AS department_names
       FROM users u
       LEFT JOIN user_departments ud ON ud.user_id = u.id
       LEFT JOIN departments d ON d.id = ud.department_id AND d.status = 'active'
       WHERE u.company_id = $1 AND u.status = 'active' AND u.id <> $2
       GROUP BY u.id
       ORDER BY u.first_name, u.last_name`,
      [request.auth.companyId, request.auth.sub]
    );
    response.json({ users: result.rows });
  }));

  router.get('/', authorize('super_admin', 'company_admin'), asyncHandler(async (request, response) => {
    const result = await db.query(
      `SELECT u.id, u.first_name, u.last_name, u.employee_code, u.job_title,
              u.mobile_number, u.username, u.country_code, u.timezone, u.email, u.role,
              u.profile_photo_url, u.status, u.last_login_at, u.created_at,
              COALESCE(array_agg(d.name ORDER BY d.name)
                FILTER (WHERE d.id IS NOT NULL), '{}') AS department_names,
              COALESCE(array_agg(d.id ORDER BY d.name)
                FILTER (WHERE d.id IS NOT NULL), '{}') AS department_ids
       FROM users u
       LEFT JOIN user_departments ud ON ud.user_id = u.id
       LEFT JOIN departments d ON d.id = ud.department_id
       WHERE u.company_id = $1 AND u.status <> 'inactive'
       GROUP BY u.id
       ORDER BY u.first_name, u.last_name`,
      [request.auth.companyId]
    );
    response.json({ users: result.rows });
  }));

  router.post('/', authorize('super_admin', 'company_admin'), validate(createSchema), asyncHandler(async (request, response) => {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const input = request.body;
      const mobileNumber = input.mobileNumber ? normalizeMobileNumber(input.mobileNumber) : null;
      const passwordHash = await bcrypt.hash(input.password, 12);
      const result = await client.query(
        `INSERT INTO users
          (company_id, first_name, last_name, employee_code, job_title, mobile_number, username,
           country_code, timezone, email, password_hash, role, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id, company_id, first_name, last_name, employee_code, job_title,
                   mobile_number, username, country_code, timezone, email, role, profile_photo_url, status, created_at`,
        [request.auth.companyId, input.firstName, input.lastName ?? null,
          input.employeeCode ?? null, input.jobTitle ?? null, mobileNumber,
          input.username ?? null, input.countryCode ?? null, input.timezone ?? null, input.email ?? null,
          passwordHash, input.role, request.auth.sub]
      );

      for (const departmentId of input.departmentIds) {
        const department = await client.query(
          'SELECT id FROM departments WHERE id = $1 AND company_id = $2 AND status = $3',
          [departmentId, request.auth.companyId, 'active']
        );
        if (!department.rows[0]) throw new AppError(400, 'invalid_department', 'A selected department is invalid');
        await client.query(
          'INSERT INTO user_departments (user_id, department_id) VALUES ($1, $2)',
          [result.rows[0].id, departmentId]
        );
      }

      await client.query('COMMIT');
      response.status(201).json({ user: result.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.patch('/:id', authorize('super_admin', 'company_admin'), validate(z.object({ id: z.string().uuid() }), 'params'), validate(updateSchema), asyncHandler(async (request, response) => {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const currentResult = await client.query(
        'SELECT id, role FROM users WHERE id = $1 AND company_id = $2 FOR UPDATE',
        [request.params.id, request.auth.companyId]
      );
      const currentUser = currentResult.rows[0];
      if (!currentUser) throw notFound('User not found');
      if (currentUser.role === 'super_admin' && request.auth.role !== 'super_admin') {
        throw new AppError(403, 'protected_super_admin', 'Only a super administrator can change this account');
      }
      if (request.params.id === request.auth.sub && request.body.role && request.body.role !== currentUser.role) {
        throw new AppError(400, 'self_role_change', 'You cannot change your own administrator role');
      }

      const input = request.body;
      const result = await client.query(
        `UPDATE users SET
           first_name = COALESCE($1, first_name),
           last_name = CASE WHEN $2::boolean THEN $3 ELSE last_name END,
           employee_code = CASE WHEN $4::boolean THEN $5 ELSE employee_code END,
           job_title = CASE WHEN $6::boolean THEN $7 ELSE job_title END,
           mobile_number = COALESCE($8, mobile_number),
           country_code = CASE WHEN $9::boolean THEN $10 ELSE country_code END,
           timezone = CASE WHEN $11::boolean THEN $12 ELSE timezone END,
           email = CASE WHEN $13::boolean THEN $14 ELSE email END,
           role = COALESCE($15, role),
           updated_at = now()
         WHERE id = $16 AND company_id = $17
         RETURNING id, company_id, first_name, last_name, employee_code, job_title,
                   mobile_number, country_code, timezone, email, role, profile_photo_url, status, updated_at`,
        [input.firstName, Object.hasOwn(input, 'lastName'), input.lastName || null,
          Object.hasOwn(input, 'employeeCode'), input.employeeCode || null,
          Object.hasOwn(input, 'jobTitle'), input.jobTitle || null,
          input.mobileNumber ? normalizeMobileNumber(input.mobileNumber) : null,
          Object.hasOwn(input, 'countryCode'), input.countryCode || null,
          Object.hasOwn(input, 'timezone'), input.timezone || null,
          Object.hasOwn(input, 'email'), input.email || null,
          input.role, request.params.id, request.auth.companyId]
      );

      if (input.departmentIds) {
        await replaceUserDepartments(client, request.auth.companyId, request.params.id, input.departmentIds);
      }
      await client.query('COMMIT');
      response.json({ user: result.rows[0] });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));

  router.patch('/:id/password', authorize('super_admin', 'company_admin'), validate(z.object({ id: z.string().uuid() }), 'params'), validate(passwordSchema), asyncHandler(async (request, response) => {
    const passwordHash = await bcrypt.hash(request.body.newPassword, 12);
    const result = await db.query(
      // An administrator now knows this password, so it no longer proves who owns linked accounts.
      `UPDATE users SET password_hash = $1, updated_at = now(),
         account_link_id = CASE WHEN id = $5::uuid THEN account_link_id ELSE NULL END
       WHERE id = $2 AND company_id = $3 AND (role <> 'super_admin' OR $4 = 'super_admin')
       RETURNING id, first_name, last_name, updated_at`,
      [passwordHash, request.params.id, request.auth.companyId, request.auth.role, request.auth.sub]
    );
    if (!result.rows[0]) throw notFound('User not found');
    response.json({ user: result.rows[0] });
  }));

  router.patch('/:id/status', authorize('super_admin', 'company_admin'), validate(z.object({ id: z.string().uuid() }), 'params'), validate(z.object({ status: z.enum(['active', 'inactive', 'suspended']) })), asyncHandler(async (request, response) => {
    if (request.params.id === request.auth.sub && request.body.status !== 'active') {
      throw new AppError(400, 'self_deactivation', 'You cannot deactivate your own account');
    }
    const result = await db.query(
      `UPDATE users SET status = $1,
         deactivated_at = CASE WHEN $1 = 'active' THEN NULL ELSE now() END,
         deactivated_by = CASE WHEN $1 = 'active' THEN NULL ELSE $2::uuid END,
         updated_at = now()
       WHERE id = $3 AND company_id = $4 AND (role <> 'super_admin' OR $5 = 'super_admin')
       RETURNING id, first_name, last_name, mobile_number, role, status, updated_at`,
      [request.body.status, request.auth.sub, request.params.id, request.auth.companyId, request.auth.role]
    );
    if (!result.rows[0]) throw notFound('User not found');
    if (request.body.status !== 'active') disconnectUser(request, request.params.id);
    response.json({ user: result.rows[0] });
  }));

  router.delete('/:id', authorize('super_admin', 'company_admin'), validate(z.object({ id: z.string().uuid() }), 'params'), asyncHandler(async (request, response) => {
    if (request.params.id === request.auth.sub) {
      throw new AppError(400, 'self_delete', 'You cannot delete your own account');
    }
    const targetResult = await db.query(
      'SELECT id, role FROM users WHERE id = $1 AND company_id = $2 AND status <> $3',
      [request.params.id, request.auth.companyId, 'inactive']
    );
    const target = targetResult.rows[0];
    if (!target) throw notFound('User not found');
    if (target.role === 'super_admin') {
      throw new AppError(403, 'protected_super_admin', 'The super administrator account cannot be deleted');
    }
    await db.query(
      `UPDATE users SET status = 'inactive', is_online = false, deactivated_at = now(),
         deactivated_by = $1, updated_at = now()
       WHERE id = $2 AND company_id = $3`,
      [request.auth.sub, request.params.id, request.auth.companyId]
    );
    await db.query('DELETE FROM user_departments WHERE user_id = $1', [request.params.id]);
    await db.query(
      `UPDATE user_devices SET status = 'revoked', updated_at = now()
       WHERE user_id = $1 AND company_id = $2`,
      [request.params.id, request.auth.companyId]
    );
    disconnectUser(request, request.params.id);
    response.json({ deleted: true, userId: request.params.id });
  }));

  return router;
}
