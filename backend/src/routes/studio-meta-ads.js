import { z } from 'zod';
import { env } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError } from '../lib/errors.js';
import { decryptToken, encryptToken, readMetaAdsState } from '../lib/instagram.js';
import { connectMetaAds, listMetaAdsAccounts, metaAdsConfigured, MetaAdsError, authorizeMetaAdsUrl, readMetaCampaignInsights } from '../lib/meta-ads.js';
import { validate } from '../middleware/validate.js';

const completeInput = z.object({ code: z.string().min(1).max(2048), state: z.string().min(1).max(2048) });
const selectionInput = z.object({ selected: z.boolean() });
const accountParams = z.object({ adAccountId: z.string().regex(/^\d{1,40}$/) });
const insightsQuery = z.object({
  period: z.enum(['last_7d', 'last_30d', 'last_90d']),
  after: z.string().min(1).max(2048).optional(),
});

function assertAdsAdmin(request) {
  if (!request.studio.enabled || request.studio.role !== 'company_admin') {
    throw new AppError(403, 'forbidden', 'Only an organization admin can connect Meta Ads and select its ad accounts');
  }
}

function requireAdsAdmin(request, _response, next) {
  try {
    assertAdsAdmin(request);
    next();
  } catch (error) {
    next(error);
  }
}

function requireConfigured(_request, _response, next) {
  next(metaAdsConfigured() ? undefined
    : new AppError(503, 'meta_ads_unconfigured', 'Meta Ads connection is not configured. Set the Ads Login for Business configuration and callback URL first.'));
}

export function addStudioMetaAdsRoutes(router, db) {
  router.get('/meta-ads/accounts/:adAccountId/insights', requireAdsAdmin, validate(accountParams, 'params'),
    asyncHandler(async (request, response) => {
      const query = insightsQuery.safeParse(request.query);
      if (!query.success) throw new AppError(400, 'validation_error', 'Choose a valid campaign reporting period and cursor.');
      const companyId = request.studio.id;
      const { adAccountId } = request.params;
      const { rows: [connection] } = await db.query(
        `SELECT c.token_encrypted, c.permissions
         FROM studio_meta_ads_connections c
         JOIN studio_meta_ad_accounts a ON a.company_id = c.company_id AND a.ad_account_id = $2
           AND a.selected AND a.last_seen_at IS NOT NULL
         WHERE c.company_id = $1 AND c.status = 'connected'
           AND (c.expires_at IS NULL OR c.expires_at > now())`,
        [companyId, adAccountId]
      );
      if (!connection) throw new AppError(404, 'meta_ads_account_unavailable', 'Select a current Meta ad account to view its reports.');
      if (!connection.permissions.includes('ads_read')) {
        throw new AppError(409, 'meta_ads_read_required', 'Reconnect Meta Ads and grant ads_read to view campaign performance.');
      }
      try {
        const report = await readMetaCampaignInsights(decryptToken(connection.token_encrypted, companyId), adAccountId, query.data);
        response.setHeader('Cache-Control', 'no-store');
        response.json(report);
      } catch (error) {
        if (!(error instanceof MetaAdsError)) throw error;
        throw new AppError(error.expired ? 409 : 502, 'meta_ads_insights', error.message);
      }
    }));

  router.get('/meta-ads', asyncHandler(async (request, response) => {
    assertAdsAdmin(request);
    const companyId = request.studio.id;
    const [{ rows: [connection] }, { rows: accounts }] = await Promise.all([
      db.query(
        `SELECT meta_user_id, permissions, expires_at, connected_at,
                (expires_at IS NOT NULL AND expires_at <= now()) AS expired
         FROM studio_meta_ads_connections WHERE company_id = $1`, [companyId]
      ),
      db.query(
        `SELECT ad_account_id, name, account_status, currency, timezone_name, business_id, business_name,
                selected, last_seen_at
         FROM studio_meta_ad_accounts WHERE company_id = $1 ORDER BY lower(name), ad_account_id`, [companyId]
      ),
    ]);
    response.setHeader('Cache-Control', 'no-store');
    response.json({
      configured: metaAdsConfigured(),
      connection: connection ? {
        connected: true, expired: connection.expired,
        permissions: connection.permissions, expiresAt: connection.expires_at, connectedAt: connection.connected_at,
      } : { connected: false, expired: false, permissions: [], expiresAt: null, connectedAt: null },
      accounts,
    });
  }));

  router.post('/meta-ads/connect', requireAdsAdmin, requireConfigured, asyncHandler(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.json({ url: authorizeMetaAdsUrl({ userId: request.auth.sub, companyId: request.studio.id }) });
  }));

  router.post('/meta-ads/complete', requireAdsAdmin, requireConfigured, validate(completeInput), asyncHandler(async (request, response) => {
    const state = readMetaAdsState(request.body.state);
    if (!state || state.userId !== request.auth.sub || state.companyId !== request.studio.id || state.accountId !== 'company') {
      throw new AppError(400, 'meta_ads_state', 'This Meta Ads authorization expired or belongs to another organization. Start again.');
    }
    let connection;
    try {
      connection = await connectMetaAds(request.body.code);
    } catch (error) {
      if (!(error instanceof MetaAdsError)) throw error;
      throw new AppError(502, 'meta_ads_connection', error.message);
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO studio_meta_ads_connections
           (company_id, meta_user_id, token_encrypted, permissions, connected_by, expires_at, config_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (company_id) DO UPDATE SET meta_user_id = EXCLUDED.meta_user_id,
           token_encrypted = EXCLUDED.token_encrypted, permissions = EXCLUDED.permissions,
           connected_by = EXCLUDED.connected_by, expires_at = EXCLUDED.expires_at,
           config_id = EXCLUDED.config_id, connected_at = now(), status = 'connected'`,
        [request.studio.id, connection.userId, encryptToken(connection.token, request.studio.id),
          connection.permissions, request.auth.sub, connection.expiresAt, env.STUDIO_META_ADS_CONFIG_ID]
      );
      for (const account of connection.accounts) {
        await client.query(
          `INSERT INTO studio_meta_ad_accounts
             (company_id, ad_account_id, name, account_status, currency, timezone_name, business_id, business_name, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
           ON CONFLICT (company_id, ad_account_id) DO UPDATE SET name = EXCLUDED.name,
             account_status = EXCLUDED.account_status, currency = EXCLUDED.currency,
             timezone_name = EXCLUDED.timezone_name, business_id = EXCLUDED.business_id,
             business_name = EXCLUDED.business_name, last_seen_at = now()`,
          [request.studio.id, account.id, account.name, account.status, account.currency,
            account.timezone, account.businessId, account.businessName]
        );
      }
      await client.query(
        `UPDATE studio_meta_ad_accounts SET last_seen_at = NULL, selected = false
         WHERE company_id = $1 AND NOT (ad_account_id = ANY($2::text[]))`,
        [request.studio.id, connection.accounts.map(({ id }) => id)]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    response.json({ connected: true, accountsFound: connection.accounts.length, permissions: connection.permissions });
  }));

  router.put('/meta-ads/accounts/:adAccountId', requireAdsAdmin, requireConfigured, validate(accountParams, 'params'), validate(selectionInput), asyncHandler(async (request, response) => {
    const { rows: [account] } = await db.query(
      `UPDATE studio_meta_ad_accounts a SET selected = $3
       FROM studio_meta_ads_connections c
       WHERE a.company_id = $1 AND a.ad_account_id = $2 AND c.company_id = a.company_id
         AND c.status = 'connected' AND (c.expires_at IS NULL OR c.expires_at > now())
         AND (NOT $3::boolean OR a.account_status = 1)
         AND a.last_seen_at IS NOT NULL
       RETURNING a.ad_account_id, a.selected`,
      [request.studio.id, request.params.adAccountId, request.body.selected]
    );
    if (!account) throw new AppError(404, 'meta_ad_account_unavailable', 'This ad account is not currently available to the connected organization. Reconnect Meta Ads and try again.');
    response.json(account);
  }));

  router.post('/meta-ads/refresh', requireAdsAdmin, requireConfigured, asyncHandler(async (request, response) => {
    const { rows: [stored] } = await db.query(
      `SELECT token_encrypted, expires_at FROM studio_meta_ads_connections
       WHERE company_id = $1 AND status = 'connected'`, [request.studio.id]
    );
    if (!stored) throw new AppError(409, 'meta_ads_not_connected', 'Connect this organization to Meta Ads first.');
    if (stored.expires_at && new Date(stored.expires_at) <= new Date()) {
      throw new AppError(409, 'meta_ads_expired', 'The Meta Ads connection expired. Reconnect the organization.');
    }
    let accounts;
    try {
      accounts = await listMetaAdsAccounts(decryptToken(stored.token_encrypted, request.studio.id));
    } catch (error) {
      if (!(error instanceof MetaAdsError)) throw error;
      throw new AppError(error.expired ? 409 : 502, 'meta_ads_refresh', error.message);
    }
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      for (const account of accounts) {
        await client.query(
          `INSERT INTO studio_meta_ad_accounts
             (company_id, ad_account_id, name, account_status, currency, timezone_name, business_id, business_name, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
           ON CONFLICT (company_id, ad_account_id) DO UPDATE SET name = EXCLUDED.name,
             account_status = EXCLUDED.account_status, currency = EXCLUDED.currency,
             timezone_name = EXCLUDED.timezone_name, business_id = EXCLUDED.business_id,
             business_name = EXCLUDED.business_name, last_seen_at = now()`,
          [request.studio.id, account.id, account.name, account.status, account.currency, account.timezone, account.businessId, account.businessName]
        );
      }
      await client.query(
        `UPDATE studio_meta_ad_accounts SET last_seen_at = NULL, selected = false
         WHERE company_id = $1 AND NOT (ad_account_id = ANY($2::text[]))`,
        [request.studio.id, accounts.map(({ id }) => id)]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    response.json({ accountsFound: accounts.length });
  }));

  router.delete('/meta-ads', requireAdsAdmin, requireConfigured, asyncHandler(async (request, response) => {
    await db.query('DELETE FROM studio_meta_ads_connections WHERE company_id = $1', [request.studio.id]);
    response.status(204).end();
  }));
}
