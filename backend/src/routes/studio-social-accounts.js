import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { instagramConfigured } from '../lib/instagram.js';
import { facebookConfigured } from '../lib/facebook.js';
import { validate } from '../middleware/validate.js';

const accountInput = z.object({
  platform: z.enum(['instagram', 'youtube', 'facebook', 'linkedin', 'tiktok', 'x']),
  displayName: z.string().trim().min(1).max(100),
  handle: z.string().trim().transform((handle) => handle.replace(/^@/, '')).pipe(
    z.string().min(1).max(100).regex(/^[\p{L}\p{M}\p{N}._-]+$/u, 'Enter a handle or page ID without a URL')
  )
});
const grantParams = z.object({ accountId: z.string().uuid(), userId: z.string().uuid() });
const accountParams = grantParams.pick({ accountId: true });
const grantInput = z.object({ role: z.enum(['editor', 'approver', 'publisher']), granted: z.boolean() });

export function addStudioSocialAccountRoutes(router, db, requireAdmin) {
  router.get('/social-accounts', asyncHandler(async (request, response) => {
    const { id, enabled, role } = request.studio;
    if (!enabled || !['company_admin', 'user'].includes(role)) {
      throw new AppError(403, 'forbidden', 'Social accounts require access to an enabled Studio');
    }
    const result = await db.query(
      `SELECT a.id, a.platform, a.display_name, a.handle,
              (SELECT CASE WHEN s.provider_config_id IS NULL OR s.expires_at <= now() THEN 'expired' ELSE s.status END
               FROM studio_social_connections s WHERE s.company_id = a.company_id AND s.account_id = a.id) AS connection_status,
              COALESCE(jsonb_agg(jsonb_build_object('userId', r.user_id, 'role', r.role)
                ORDER BY r.user_id, r.role) FILTER (WHERE r.user_id IS NOT NULL), '[]'::jsonb) AS grants
       FROM studio_social_accounts a
       LEFT JOIN studio_social_account_roles r
         ON r.company_id = a.company_id AND r.account_id = a.id
         AND ($3::boolean OR r.user_id = $2)
       WHERE a.company_id = $1 AND ($3::boolean OR r.user_id IS NOT NULL)
       GROUP BY a.id
       ORDER BY a.platform, lower(a.display_name), a.id`,
      [id, request.auth.sub, role === 'company_admin']
    );
    response.json({ accounts: result.rows, instagramAvailable: instagramConfigured(), facebookAvailable: facebookConfigured() });
  }));

  router.post('/social-accounts', requireAdmin, validate(accountInput), asyncHandler(async (request, response) => {
    const { platform, displayName, handle } = request.body;
    const result = await db.query(
      `INSERT INTO studio_social_accounts (company_id, platform, display_name, handle)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING
       RETURNING id, platform, display_name, handle`,
      [request.studio.id, platform, displayName, handle]
    );
    if (!result.rows[0]) {
      throw new AppError(409, 'social_account_exists', 'This platform and handle are already registered in the organisation');
    }
    response.status(201).json({ account: { ...result.rows[0], grants: [] } });
  }));

  router.put('/social-accounts/:accountId/members/:userId', requireAdmin,
    validate(grantParams, 'params'), validate(grantInput), asyncHandler(async (request, response) => {
      const { accountId, userId } = request.params;
      const { role, granted } = request.body;
      const update = granted
        ? `INSERT INTO studio_social_account_roles (company_id, account_id, user_id, role)
           SELECT company_id, account_id, user_id, $4 FROM eligible
           ON CONFLICT DO NOTHING`
        : `DELETE FROM studio_social_account_roles r USING eligible e
           WHERE r.company_id = e.company_id AND r.account_id = e.account_id
             AND r.user_id = e.user_id AND r.role = $4`;
      const result = await db.query(
        `WITH eligible AS (
           SELECT a.company_id, a.id AS account_id, u.id AS user_id
           FROM studio_social_accounts a
           JOIN users u ON u.company_id = a.company_id
           WHERE a.company_id = $1 AND a.id = $2 AND u.id = $3
             AND u.status = 'active' AND u.role IN ('user', 'company_admin')
           FOR KEY SHARE OF a, u
         ), updated AS (${update})
         SELECT user_id FROM eligible`,
        [request.studio.id, accountId, userId, role]
      );
      if (!result.rows[0]) throw notFound('Social account or active Studio member not found');
      response.json({ accountId, userId, role, granted });
    })
  );

  router.delete('/social-accounts/:accountId', requireAdmin, validate(accountParams, 'params'), asyncHandler(async (request, response) => {
    const target = [request.studio.id, request.params.accountId];
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const account = await client.query(
        'SELECT id FROM studio_social_accounts WHERE company_id = $1 AND id = $2 FOR UPDATE', target
      );
      if (!account.rowCount) throw notFound('Social account not found');

      const destinations = await client.query(
        'SELECT publish_state, ad_delivery FROM studio_post_destinations WHERE company_id = $1 AND account_id = $2 FOR UPDATE', target
      );
      if (destinations.rows.some(({ad_delivery})=>ad_delivery && (!ad_delivery.endsAt || Date.parse(ad_delivery.endsAt)>Date.now()))) {
        throw new AppError(409, 'ad_pending', 'Resolve outstanding promotions before removing this account.');
      }
      if (destinations.rows.some(({ publish_state }) => publish_state === 'processing')) {
        throw new AppError(409, 'publish_in_progress', 'Wait for publishing to finish before removing this account.');
      }

      await client.query('DELETE FROM studio_social_accounts WHERE company_id = $1 AND id = $2', target);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    response.status(204).end();
  }));
}
