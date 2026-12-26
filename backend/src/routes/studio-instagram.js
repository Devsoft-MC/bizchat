import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import {
  authorizeUrl, connectWithCode, encryptToken, instagramConfigured, InstagramError, instagramJpeg, readMediaToken, readState
} from '../lib/instagram.js';
import { validate } from '../middleware/validate.js';

const accountParams = z.object({ accountId: z.string().uuid() });
const completeInput = z.object({ code: z.string().min(1).max(2048), state: z.string().min(1).max(2048) });

function requireConfigured(_request, _response, next) {
  next(instagramConfigured() ? undefined
    : new AppError(503, 'instagram_unconfigured', 'Automatic Instagram posting is not set up on this server yet'));
}

export function addStudioInstagramRoutes(router, db, requireAdmin) {
  async function findAccount(companyId, accountId) {
    const { rows: [account] } = await db.query(
      "SELECT id, handle FROM studio_social_accounts WHERE company_id = $1 AND id = $2 AND platform = 'instagram'",
      [companyId, accountId]
    );
    if (!account) throw notFound('Instagram account not found');
    return account;
  }

  router.post('/social-accounts/:accountId/instagram/connect', requireAdmin, requireConfigured, validate(accountParams, 'params'),
    asyncHandler(async (request, response) => {
      const account = await findAccount(request.studio.id, request.params.accountId);
      response.setHeader('Cache-Control', 'no-store');
      response.json({ url: authorizeUrl({ userId: request.auth.sub, companyId: request.studio.id, accountId: account.id }) });
    }));

  router.post('/instagram/complete', requireAdmin, requireConfigured, validate(completeInput), asyncHandler(async (request, response) => {
    const state = readState(request.body.state);
    // The approval only counts for the signed-in admin who started it.
    if (!state || state.userId !== request.auth.sub || state.companyId !== request.studio.id) {
      throw new AppError(400, 'instagram_state', 'This Instagram approval has expired or was started by another account. Connect again.');
    }
    const account = await findAccount(request.studio.id, state.accountId);
    let connection;
    try {
      connection = await connectWithCode(request.body.code, account.handle);
    } catch (error) {
      if (!(error instanceof InstagramError)) throw error;
      throw new AppError(502, 'instagram_connection', `${error.message} Try connecting again.`);
    }
    if (!connection) {
      throw new AppError(409, 'instagram_wrong_account',
        `Meta did not share @${account.handle}. Connect again and select that Instagram account.`);
    }
    await db.query(
      `INSERT INTO studio_social_connections (company_id, account_id, provider_user_id, username, token_encrypted, connected_by, expires_at,
         provider_business_id, provider_config_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (company_id, account_id) DO UPDATE SET provider_user_id = EXCLUDED.provider_user_id, username = EXCLUDED.username,
         token_encrypted = EXCLUDED.token_encrypted, connected_by = EXCLUDED.connected_by, expires_at = EXCLUDED.expires_at,
         provider_business_id = EXCLUDED.provider_business_id, provider_config_id = EXCLUDED.provider_config_id,
         status = 'connected', connected_at = now()`,
      [request.studio.id, account.id, connection.userId, connection.username,
        encryptToken(connection.token, account.id), request.auth.sub, connection.expiresAt, connection.businessId, connection.configId]
    );
    response.json({ accountId: account.id, username: connection.username });
  }));

  router.delete('/social-accounts/:accountId/instagram', requireAdmin, validate(accountParams, 'params'), asyncHandler(async (request, response) => {
    const account = await findAccount(request.studio.id, request.params.accountId);
    await db.query('DELETE FROM studio_social_connections WHERE company_id = $1 AND account_id = $2', [request.studio.id, account.id]);
    response.status(204).end();
  }));
}

// Instagram downloads media itself and cannot sign in, so this route accepts only a short-lived signed link
// and serves the file only while that post is being published.
export function createStudioMediaRouter(db) {
  const router = Router();
  router.get('/:token', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }), asyncHandler(async (request, response) => {
    const link = instagramConfigured() ? readMediaToken(request.params.token) : null;
    if (!link) throw notFound('Media not found');
    const { rows: [post] } = await db.query(
      `SELECT p.media, p.media_type FROM studio_post_destinations d
       JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
       WHERE d.id = $1 AND d.auto_publish AND d.status = 'approved' AND d.publish_state = 'processing'`,
      [link.destinationId]
    );
    if (!post) throw notFound('Media not found');
    const video = post.media_type === 'video/mp4';
    response.setHeader('Cache-Control', 'no-store');
    response.type(video ? 'video/mp4' : 'image/jpeg').send(video ? post.media : await instagramJpeg(post.media));
  }));
  return router;
}
