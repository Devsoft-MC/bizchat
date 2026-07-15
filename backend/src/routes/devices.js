import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { notFound } from '../lib/errors.js';
import { webPushConfigured, webPushPublicKey } from '../lib/push-notifications.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const pushTokenSchema = z.object({
  pushToken: z.string().trim().min(20).max(4096),
  deviceType: z.enum(['web', 'ios', 'android']),
  deviceName: z.string().trim().max(160).optional()
});

const revokePushTokenSchema = pushTokenSchema.pick({ pushToken: true });
const deviceIdSchema = z.object({ deviceId: z.string().uuid() });
const publicKeySchema = z.string().trim().min(32).max(8192);
const keyBundleSchema = z.object({
  protocolVersion: z.string().trim().min(1).max(64),
  identityPublicKey: publicKeySchema,
  signedPrekeyId: z.number().int().nonnegative(),
  signedPrekey: publicKeySchema,
  signedPrekeySignature: publicKeySchema,
  oneTimePrekeys: z.array(z.object({
    keyId: z.number().int().nonnegative(),
    publicKey: publicKeySchema,
  })).max(100).default([]),
}).superRefine((value, context) => {
  const ids = new Set();
  value.oneTimePrekeys.forEach((prekey, index) => {
    if (ids.has(prekey.keyId)) {
      context.addIssue({ code: 'custom', path: ['oneTimePrekeys', index, 'keyId'], message: 'Key IDs must be unique' });
    }
    ids.add(prekey.keyId);
  });
});

async function withTransaction(db, callback) {
  if (!db.connect) return callback(db);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function createDevicesRouter(db) {
  const router = Router();
  router.use(authenticate);

  router.get('/web-push-config', asyncHandler(async (_request, response) => {
    response.json({
      enabled: webPushConfigured(),
      publicKey: webPushPublicKey(),
    });
  }));

  router.post('/push-token', validate(pushTokenSchema), asyncHandler(async (request, response) => {
    const { pushToken, deviceType, deviceName } = request.body;
    const saved = await db.query(
      `WITH source AS (
         SELECT mobile_number, email
         FROM users
         WHERE id = $1 AND company_id = $2 AND status = 'active'
       ), linked_users AS (
         SELECT target.id AS user_id, target.company_id
         FROM source
         JOIN users target
           ON target.status = 'active'
          AND (
            (target.id = $1 AND target.company_id = $2)
            OR
            (source.mobile_number IS NOT NULL AND target.mobile_number = source.mobile_number)
            OR (source.email IS NOT NULL AND target.email = source.email)
          )
         JOIN companies company ON company.id = target.company_id AND company.status = 'active'
       ), updated AS (
         UPDATE user_devices device
         SET device_type = $3, device_name = $4, status = 'active',
             last_active_at = now(), updated_at = now()
         FROM linked_users linked
         WHERE device.company_id = linked.company_id
           AND device.user_id = linked.user_id
           AND device.push_token = $5
         RETURNING device.id, device.company_id, device.user_id, device.device_type,
                   device.device_name, device.status, device.last_active_at
       ), inserted AS (
         INSERT INTO user_devices
           (company_id, user_id, device_type, device_name, push_token, last_active_at)
         SELECT linked.company_id, linked.user_id, $3, $4, $5, now()
         FROM linked_users linked
         WHERE NOT EXISTS (
           SELECT 1 FROM user_devices existing
           WHERE existing.company_id = linked.company_id
             AND existing.user_id = linked.user_id
             AND existing.push_token = $5
         )
         RETURNING id, company_id, user_id, device_type, device_name, status, last_active_at
       )
       SELECT id, device_type, device_name, status, last_active_at
       FROM (
         SELECT * FROM updated
         UNION ALL
         SELECT * FROM inserted
       ) saved
       WHERE company_id = $2 AND user_id = $1
       LIMIT 1`,
      [request.auth.sub, request.auth.companyId, deviceType, deviceName ?? null, pushToken]
    );

    if (!saved.rows[0]) throw notFound('Active user not found');
    response.status(201).json({ device: saved.rows[0] });
  }));

  router.delete('/push-token', validate(revokePushTokenSchema), asyncHandler(async (request, response) => {
    const result = await db.query(
      `WITH source AS (
         SELECT mobile_number, email
         FROM users
         WHERE id = $1 AND company_id = $2
       ), linked_users AS (
         SELECT target.id AS user_id, target.company_id
         FROM source
         JOIN users target
           ON (
            (target.id = $1 AND target.company_id = $2)
            OR
            (source.mobile_number IS NOT NULL AND target.mobile_number = source.mobile_number)
            OR (source.email IS NOT NULL AND target.email = source.email)
          )
       )
       UPDATE user_devices device
       SET status = 'revoked', last_active_at = now(), updated_at = now()
       FROM linked_users linked
       WHERE device.company_id = linked.company_id
         AND device.user_id = linked.user_id
         AND device.push_token = $3
         AND device.status <> 'revoked'
       RETURNING device.id`,
      [request.auth.sub, request.auth.companyId, request.body.pushToken]
    );
    response.json({ revoked: Boolean(result.rows[0]) });
  }));

  router.put('/:deviceId/key-bundle', validate(deviceIdSchema, 'params'), validate(keyBundleSchema), asyncHandler(async (request, response) => {
    const bundle = await withTransaction(db, async (client) => {
      const device = await client.query(
        `SELECT id FROM user_devices
         WHERE id = $1 AND company_id = $2 AND user_id = $3 AND status = 'active'
         FOR UPDATE`,
        [request.params.deviceId, request.auth.companyId, request.auth.sub]
      );
      if (!device.rows[0]) throw notFound('Active device not found');

      const saved = await client.query(
        `INSERT INTO device_key_bundles
          (device_id, company_id, user_id, protocol_version, identity_public_key,
           signed_prekey_id, signed_prekey, signed_prekey_signature)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (device_id) DO UPDATE
         SET protocol_version = EXCLUDED.protocol_version,
             identity_public_key = EXCLUDED.identity_public_key,
             signed_prekey_id = EXCLUDED.signed_prekey_id,
             signed_prekey = EXCLUDED.signed_prekey,
             signed_prekey_signature = EXCLUDED.signed_prekey_signature,
             updated_at = now()
         RETURNING device_id, protocol_version, signed_prekey_id, updated_at`,
        [
          request.params.deviceId,
          request.auth.companyId,
          request.auth.sub,
          request.body.protocolVersion,
          request.body.identityPublicKey,
          request.body.signedPrekeyId,
          request.body.signedPrekey,
          request.body.signedPrekeySignature,
        ]
      );

      await client.query(
        'DELETE FROM device_one_time_prekeys WHERE device_id = $1 AND claimed_at IS NULL',
        [request.params.deviceId]
      );
      for (const prekey of request.body.oneTimePrekeys) {
        await client.query(
          `INSERT INTO device_one_time_prekeys (device_id, key_id, public_key)
           VALUES ($1, $2, $3)
           ON CONFLICT (device_id, key_id) DO UPDATE
           SET public_key = EXCLUDED.public_key, claimed_at = NULL, claimed_by_device_id = NULL`,
          [request.params.deviceId, prekey.keyId, prekey.publicKey]
        );
      }
      return saved.rows[0];
    });

    response.json({ bundle: { ...bundle, one_time_prekey_count: request.body.oneTimePrekeys.length } });
  }));

  return router;
}
