import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import {
  authorizeUrl, connectWithCode, encryptToken, instagramConfigured, InstagramError, instagramJpeg, readFacebookState, readMediaToken, readState
} from '../lib/instagram.js';
import { authorizeFacebookUrl, connectFacebookPage, facebookConfigured, FacebookError } from '../lib/facebook.js';
import { env } from '../config/env.js';
import { validate } from '../middleware/validate.js';

const accountParams = z.object({ accountId: z.string().uuid() });
const completeInput = z.object({ code: z.string().min(1).max(2048), state: z.string().min(1).max(2048) });

export function addStudioPublishingConnectionRoutes(router, db, requireAdmin) {
  addConnectionRoutes(router, db, requireAdmin, {
    platform: 'instagram', label: 'Instagram', configured: instagramConfigured, authorize: authorizeUrl,
    readApproval: readState, connect: connectWithCode, ProviderError: InstagramError,
  });
  addConnectionRoutes(router, db, requireAdmin, {
    platform: 'facebook', label: 'Facebook', configured: facebookConfigured, authorize: authorizeFacebookUrl,
    readApproval: readFacebookState, connect: connectFacebookPage, ProviderError: FacebookError,
  });
}

function addConnectionRoutes(router, db, requireAdmin, { platform, label, configured, authorize, readApproval, connect, ProviderError }) {
  function requireConfigured(_request, _response, next) {
    next(configured() ? undefined
      : new AppError(503, `${platform}_unconfigured`, `Automatic ${label} posting is not set up on this server yet`));
  }
  async function findAccount(companyId, accountId) {
    const { rows: [account] } = await db.query(
      'SELECT id, handle FROM studio_social_accounts WHERE company_id = $1 AND id = $2 AND platform = $3',
      [companyId, accountId, platform]
    );
    if (!account) throw notFound(`${label} account not found`);
    return account;
  }

  router.post(`/social-accounts/:accountId/${platform}/connect`, requireAdmin, requireConfigured, validate(accountParams, 'params'),
    asyncHandler(async (request, response) => {
      const account = await findAccount(request.studio.id, request.params.accountId);
      response.setHeader('Cache-Control', 'no-store');
      response.json({ url: authorize({ userId: request.auth.sub, companyId: request.studio.id, accountId: account.id }) });
    }));

  router.post(`/${platform}/complete`, requireAdmin, requireConfigured, validate(completeInput), asyncHandler(async (request, response) => {
    const state = readApproval(request.body.state);
    // The approval only counts for the signed-in admin who started it.
    if (!state || state.userId !== request.auth.sub || state.companyId !== request.studio.id) {
      throw new AppError(400, `${platform}_state`, `This ${label} approval has expired or was started by another account. Connect again.`);
    }
    const account = await findAccount(request.studio.id, state.accountId);
    let connection;
    try {
      connection = await connect(request.body.code, account.handle);
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      throw new AppError(502, `${platform}_connection`, `${error.message} Try connecting again.`);
    }
    if (!connection) {
      throw new AppError(409, `${platform}_wrong_account`, platform === 'instagram'
        ? `Meta did not share @${account.handle}. Connect again and select that Instagram account.`
        : `Facebook granted the required permissions but did not issue access to Page ${account.handle}. Sign in with the Facebook profile that manages this Page and select it if prompted.`);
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
        encryptToken(connection.token, account.id), request.auth.sub, connection.expiresAt ?? null, connection.businessId ?? null,
        connection.configId ?? env.STUDIO_FACEBOOK_CONFIG_ID]
    );
    response.json({ accountId: account.id, username: connection.username });
  }));

  router.delete(`/social-accounts/:accountId/${platform}`, requireAdmin, validate(accountParams, 'params'), asyncHandler(async (request, response) => {
    const account = await findAccount(request.studio.id, request.params.accountId);
    await db.query('DELETE FROM studio_social_connections WHERE company_id = $1 AND account_id = $2', [request.studio.id, account.id]);
    response.status(204).end();
  }));
}

// Meta fetches this media without a Studio login. Only a signed link for an active job can fetch it.
export function createStudioMediaRouter(db) {
  const router = Router();
  router.get('/:token', rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false }), asyncHandler(async (request, response) => {
    const link = instagramConfigured() || facebookConfigured() ? readMediaToken(request.params.token) : null;
    if (!link) throw notFound('Media not found');
    const { rows: [post] } = await db.query(
      `SELECT COALESCE(r.media, p.media) AS media, p.media_type FROM studio_post_destinations d
       JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id
       JOIN studio_social_accounts a ON a.company_id = d.company_id AND a.id = d.account_id
       LEFT JOIN studio_reel_preparations r ON r.company_id = p.company_id AND r.post_id = p.id AND a.platform = 'instagram' AND d.review_plan->>'storyId' IS NULL
       WHERE d.id = $1 AND d.auto_publish AND d.status = 'approved' AND d.publish_state = 'processing'`,
      [link.destinationId]
    );
    if (!post) throw notFound('Media not found');
    response.setHeader('Cache-Control', 'no-store');
    if (post.media_type !== 'video/mp4') return response.type('image/jpeg').send(await instagramJpeg(post.media));

    const length = post.media.length;
    response.setHeader('Accept-Ranges', 'bytes');
    response.type('video/mp4');
    const ranges = request.range(length);
    if (ranges === -1) return response.set('Content-Range', `bytes */${length}`).status(416).end();
    if (ranges?.type === 'bytes' && ranges.length === 1) {
      const [{ start, end }] = ranges;
      return response.set('Content-Range', `bytes ${start}-${end}/${length}`).status(206).send(post.media.subarray(start, end + 1));
    }
    response.send(post.media);
  }));
  return router;
}
