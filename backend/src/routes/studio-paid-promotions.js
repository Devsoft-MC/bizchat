import { z } from 'zod';
import { env } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { decryptToken } from '../lib/instagram.js';
import { createPausedFacebookBoost, estimateMetaAdsAudience, MetaAdsError, readAdBreakdown, readMetaAdReview, searchMetaAdsLocations, verifyMetaFacebookBoost } from '../lib/meta-ads.js';
import { validate } from '../middleware/validate.js';
import { addStudioInstagramPaidRoutes } from './studio-instagram-paid.js';

const params = z.object({ destinationId: z.string().uuid() });
const startsAt = z.iso.datetime({ offset: true }).refine((value) => Date.parse(value) > Date.now(), 'Choose a future campaign start');
const briefInput = z.object({
  version: z.number().int().positive().max(2147483646),
  objective: z.enum(['awareness', 'traffic', 'engagement', 'leads', 'sales']),
  countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  areaName: z.string().trim().min(1).max(120),
  radiusKm: z.number().int().min(1).max(80).nullable(),
  budgetMinor: z.number().int().min(100).max(5_000_000_000),
  currency: z.enum(['INR', 'USD', 'GBP', 'EUR']),
  callToAction: z.enum(['learn_more', 'shop_now', 'sign_up', 'contact_us', 'send_message']),
  startsAt,
  endsAt: z.iso.datetime({ offset: true }),
  adAccountId: z.string().regex(/^\d{1,40}$/).nullable().optional(),
  locationKey: z.string().regex(/^[\w:-]{1,80}$/).nullable().optional(),
  locationType: z.enum(['city', 'region']).nullable().optional(),
  locationName: z.string().trim().min(1).max(120).nullable().optional(),
  locationCountryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).nullable().optional(),
  locationCountryName: z.string().trim().min(1).max(120).nullable().optional(),
  locationRegion: z.string().trim().max(120).nullable().optional(),
}).refine(({ startsAt: start, endsAt: end }) => {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  return endMs > startMs && endMs - startMs <= 90 * 24 * 60 * 60 * 1000;
}, 'Campaign duration must be positive and no longer than 90 days').refine((input) => {
  const fields = [input.locationKey, input.locationType, input.locationName, input.locationCountryCode, input.locationCountryName];
  const hasLocation = fields.some((field) => field != null);
  return hasLocation ? fields.every((field) => field != null) && Boolean(input.adAccountId)
    && input.countryCode === input.locationCountryCode : !input.adAccountId;
}, 'Choose a Meta location and ad account together, or leave both unset');
const locationSearchInput = z.object({
  adAccountId: z.string().regex(/^\d{1,40}$/),
  countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  query: z.string().trim().min(2).max(80),
});
const approvalInput = z.object({ version: z.number().int().positive(), confirm: z.literal(true) });
const estimateInput = z.object({ version: z.number().int().positive() });
const pausedBoostInput = estimateInput.extend({
  storyId: z.string().trim().regex(/^\d{1,40}_\d{1,40}$/),
  confirmPaused: z.literal(true),
  outsideSpecialAdCategories: z.literal(true),
});
const revokeInput = z.object({ reason: z.string().trim().min(5).max(500) });

const accountAccess = `($3::boolean OR EXISTS (
  SELECT 1 FROM studio_social_account_roles r
  WHERE r.company_id = d.company_id AND r.account_id = d.account_id AND r.user_id = $2
    AND r.role = ANY($4::text[])
))`;

function requireStudio(request) {
  if (!request.studio.enabled || !['company_admin', 'user'].includes(request.studio.role)) {
    throw new AppError(403, 'forbidden', 'Paid promotion briefs require access to an enabled Studio');
  }
}

function requireBoostAdmin(request) {
  requireStudio(request);
  if (request.studio.role !== 'company_admin') {
    throw new AppError(403, 'forbidden', 'Only an organization admin can create or inspect a Meta ad.');
  }
}

const pausedBoostPath = '/post-destinations/:destinationId/paid-promotion/paused-boost';
const boostFields = 'id, approval_id, ad_account_id, story_id, platform, page_id, instagram_user_id, video_id, state, campaign_id, ad_set_id, creative_id, ad_id, updated_at';

const eligibleBoost = `
  SELECT a.id AS approval_id, a.approved_snapshot, b.ad_account_id, b.currency, c.token_encrypted
  FROM studio_post_destinations d
  JOIN studio_paid_promotion_briefs b ON b.company_id = d.company_id AND b.destination_id = d.id
  JOIN studio_paid_promotion_approvals a ON a.company_id = d.company_id AND a.destination_id = d.id
    AND a.approved_version = d.version AND a.revoked_at IS NULL
  JOIN studio_meta_ads_connections c ON c.company_id = d.company_id AND c.status = 'connected'
    AND (c.expires_at IS NULL OR c.expires_at > now()) AND 'ads_management' = ANY(c.permissions)
  JOIN studio_meta_ad_accounts ma ON ma.company_id = d.company_id AND ma.ad_account_id = b.ad_account_id
    AND ma.selected AND ma.account_status = 1 AND ma.last_seen_at IS NOT NULL AND ma.currency = b.currency
  JOIN studio_social_accounts s ON s.company_id = d.company_id AND s.id = d.account_id AND s.platform = 'facebook'
  JOIN studio_social_connections page ON page.company_id = s.company_id AND page.account_id = s.id AND page.status = 'connected'
    AND (page.expires_at IS NULL OR page.expires_at > now())
  WHERE d.company_id = $1 AND d.id = $2 AND d.version = $3 AND d.status = 'approved'
    AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid' AND d.published_at IS NULL AND b.ad_account_id = $4
    AND b.budget_minor <= $5 AND page.provider_user_id = split_part($6, '_', 1)
    AND b.objective = 'awareness' AND b.starts_at > now()
    AND b.location_key IS NOT NULL AND b.location_type IN ('city', 'region')
    AND b.location_country_code = b.country_code
`;

export function addStudioPaidPromotionRoutes(router, db) {
  async function readBoost(companyId, destinationId) {
    const { rows: [boost] } = await db.query(
      `SELECT ${boostFields} FROM studio_paid_promotion_runs WHERE company_id = $1 AND destination_id = $2`,
      [companyId, destinationId]
    );
    return boost ?? null;
  }

  addStudioInstagramPaidRoutes(router, db, { requireBoostAdmin, readBoost });

  router.get('/post-destinations/:destinationId/paid-promotion/ad-review', validate(params, 'params'), asyncHandler(async (request, response) => {
    requireBoostAdmin(request);
    const dimension = z.enum(['daily','age','gender','region']).optional().safeParse(request.query.dimension);
    if (!dimension.success) throw new AppError(400, 'invalid_dimension', 'Choose a supported report.');
    const companyId = request.studio.id;
    const { rows: [ad] } = await db.query(
      `SELECT r.*, a.currency, c.token_encrypted FROM (
         SELECT company_id, ad_id, ad_account_id, ad_set_id, campaign_id FROM studio_paid_promotion_runs
         WHERE company_id=$1 AND destination_id=$2 AND ad_id IS NOT NULL
         UNION ALL
         SELECT company_id, ad_delivery->>'ad_id', review_plan->>'account',
                ad_delivery->>'ad_set_id', ad_delivery->>'campaign_id'
         FROM studio_post_destinations WHERE company_id=$1 AND id=$2 AND ad_delivery->>'ad_id' IS NOT NULL
       ) r
       JOIN studio_meta_ads_connections c ON c.company_id = r.company_id AND c.status = 'connected'
         AND (c.expires_at IS NULL OR c.expires_at > now())
       JOIN studio_meta_ad_accounts a ON a.company_id = r.company_id AND a.ad_account_id = r.ad_account_id
         AND a.selected AND a.last_seen_at IS NOT NULL
       `,
      [companyId, request.params.destinationId]
    );
    if (!ad) throw notFound('No Meta ad is available for this post and connected ad account.');
    try {
      const token = decryptToken(ad.token_encrypted, companyId);
      response.setHeader('Cache-Control', 'no-store');
      if (dimension.data) {
        const report = await readAdBreakdown(token, ad.ad_account_id, ad.ad_id, ad.ad_set_id, ad.campaign_id, dimension.data);
        return response.json({ report });
      }
      const review = await readMetaAdReview(token, ad.ad_account_id, ad.ad_id, ad.ad_set_id, ad.campaign_id);
      response.json({ review: { ...review, currency: review.currency ?? ad.currency } });
    } catch (error) {
      if (!(error instanceof MetaAdsError)) throw error;
      throw new AppError(error.expired ? 409 : 502, 'meta_ads_ad_review', error.message);
    }
  }));

  router.get(pausedBoostPath, validate(params, 'params'), asyncHandler(async (request, response) => {
    requireBoostAdmin(request);
    const { destinationId } = request.params;
    const companyId = request.studio.id;
    const boost = await readBoost(companyId, destinationId);
    let testAccountId = null;
    if (env.STUDIO_META_ADS_TEST_ACCOUNT_ID && env.STUDIO_META_ADS_TEST_BUDGET_MINOR) {
      const { rows: [account] } = await db.query(
        `SELECT ad_account_id FROM studio_meta_ad_accounts
         WHERE company_id = $1 AND ad_account_id = $2 AND selected AND account_status = 1 AND last_seen_at IS NOT NULL`,
        [companyId, env.STUDIO_META_ADS_TEST_ACCOUNT_ID]
      );
      testAccountId = account?.ad_account_id ?? null;
    }
    response.setHeader('Cache-Control', 'no-store');
    response.json({ boost, testAccountId });
  }));

  router.post(pausedBoostPath, validate(params, 'params'), validate(pausedBoostInput), asyncHandler(async (request, response) => {
    requireBoostAdmin(request);
    const accountId = env.STUDIO_META_ADS_TEST_ACCOUNT_ID;
    const cap = env.STUDIO_META_ADS_TEST_BUDGET_MINOR;
    if (!accountId || !cap) throw new AppError(503, 'meta_ads_test_unconfigured', 'A Meta test ad account and test budget limit must be configured.');
    const companyId = request.studio.id;
    const { destinationId } = request.params;
    const { storyId, version } = request.body;
    const values = [companyId, destinationId, version, accountId, cap, storyId];
    response.setHeader('Cache-Control', 'no-store');
    const existing = await readBoost(companyId, destinationId);
    if (existing) return response.json({ boost: existing });

    const { rows: [eligible] } = await db.query(eligibleBoost, values);
    if (!eligible) throw new AppError(409, 'promotion_not_ready', 'Use an approved Awareness brief for the configured test account, within its budget cap, and a post from the connected Facebook Page.');
    const token = decryptToken(eligible.token_encrypted, companyId);
    try {
      await verifyMetaFacebookBoost(token, { accountId, currency: eligible.currency, storyId });
    } catch (error) {
      if (!(error instanceof MetaAdsError)) throw error;
      throw new AppError(error.expired ? 409 : 502, 'meta_ads_boost_preflight', error.message);
    }

    // Claim once before any Meta write. An unknown outcome must never cause a duplicate ad.
    const { rows: [run] } = await db.query(
      `WITH eligible AS (${eligibleBoost})
       INSERT INTO studio_paid_promotion_runs
         (company_id, destination_id, approval_id, requested_by, ad_account_id, story_id, approved_snapshot)
       SELECT $1, $2, approval_id, $7, ad_account_id, $6, approved_snapshot
       FROM eligible WHERE approval_id = $8 AND token_encrypted = $9
       ON CONFLICT (company_id, destination_id) DO NOTHING
       RETURNING id, ad_account_id, story_id, approved_snapshot`,
      [...values, request.auth.sub, eligible.approval_id, eligible.token_encrypted]
    );
    if (!run) {
      const boost = await readBoost(companyId, destinationId);
      if (boost) return response.json({ boost });
      throw new AppError(409, 'promotion_changed', 'The brief or Meta connection changed. Reload the brief and check its approval.');
    }
    try {
      await createPausedFacebookBoost(token, run, async (field, id) => {
        if (!['campaign_id', 'ad_set_id', 'creative_id', 'ad_id'].includes(field)) throw new Error('Unknown Meta object field');
        await db.query(
          `UPDATE studio_paid_promotion_runs SET ${field} = $3, updated_at = now() WHERE company_id = $1 AND id = $2`,
          [companyId, run.id, id]
        );
      });
    } catch (error) {
      await db.query(
        "UPDATE studio_paid_promotion_runs SET state = 'needs_review', updated_at = now() WHERE company_id = $1 AND id = $2",
        [companyId, run.id]
      );
      if (!(error instanceof MetaAdsError)) throw error;
      throw new AppError(502, 'meta_ads_boost_needs_review', `${error.message} Check Ads Manager before attempting another boost.`);
    }
    await db.query(
      "UPDATE studio_paid_promotion_runs SET state = 'created_paused', updated_at = now() WHERE company_id = $1 AND id = $2",
      [companyId, run.id]
    );
    return response.status(201).json({ boost: await readBoost(companyId, destinationId) });
  }));

  router.post('/post-destinations/:destinationId/paid-promotion/audience', validate(params, 'params'),
    validate(estimateInput), asyncHandler(async (request, response) => {
      requireStudio(request);
      const companyId = request.studio.id;
      const { rows: [target] } = await db.query(
        `SELECT b.ad_account_id, b.objective, b.location_type, b.location_key, b.radius_km, s.platform, c.token_encrypted
         FROM studio_post_destinations d
         JOIN studio_social_accounts s ON s.company_id = d.company_id AND s.id = d.account_id
         JOIN studio_paid_promotion_briefs b ON b.company_id = d.company_id AND b.destination_id = d.id
         JOIN studio_meta_ads_connections c ON c.company_id = d.company_id AND c.status = 'connected'
           AND (c.expires_at IS NULL OR c.expires_at > now())
         JOIN studio_meta_ad_accounts a ON a.company_id = d.company_id AND a.ad_account_id = b.ad_account_id
           AND a.selected AND a.account_status = 1 AND a.last_seen_at IS NOT NULL
         WHERE d.company_id = $1 AND d.id = $5 AND d.version = $6 AND d.status = 'approved'
           AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid' AND d.published_at IS NULL AND ${accountAccess}
           AND s.platform IN ('facebook', 'instagram') AND b.location_key IS NOT NULL
           AND b.location_type IN ('city', 'region') AND b.location_country_code = b.country_code`,
        [companyId, request.auth.sub, request.studio.role === 'company_admin', ['publisher'],
          request.params.destinationId, request.body.version]
      );
      if (!target) throw notFound('A current Facebook or Instagram paid brief with a selected ad account and verified location is required.');
      try {
        const estimate = await estimateMetaAdsAudience(decryptToken(target.token_encrypted, companyId), {
          accountId: target.ad_account_id, objective: target.objective, platform: target.platform,
          locationType: target.location_type, locationKey: target.location_key, radiusKm: target.radius_km,
        });
        response.setHeader('Cache-Control', 'no-store');
        response.json({ estimate });
      } catch (error) {
        if (!(error instanceof MetaAdsError)) throw error;
        throw new AppError(error.expired ? 409 : 502, 'meta_ads_audience', error.message);
      }
    }));

  router.get('/post-destinations/:destinationId/paid-promotion/accounts', validate(params, 'params'), asyncHandler(async (request, response) => {
    requireStudio(request);
    const { rows } = await db.query(
      `SELECT a.ad_account_id, a.name, a.account_status, a.currency, a.timezone_name,
              a.business_id, a.business_name, a.selected, a.last_seen_at
       FROM studio_post_destinations d
       JOIN studio_meta_ad_accounts a ON a.company_id = d.company_id AND a.selected
         AND a.account_status = 1 AND a.last_seen_at IS NOT NULL
       JOIN studio_meta_ads_connections c ON c.company_id = a.company_id AND c.status = 'connected'
         AND (c.expires_at IS NULL OR c.expires_at > now())
       WHERE d.company_id = $1 AND d.id = $5 AND d.status = 'approved'
         AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid' AND d.published_at IS NULL AND ${accountAccess}
       ORDER BY lower(a.name), a.ad_account_id`,
      [request.studio.id, request.auth.sub, request.studio.role === 'company_admin', ['publisher'], request.params.destinationId]
    );
    response.setHeader('Cache-Control', 'no-store');
    response.json({ accounts: rows });
  }));

  router.post('/post-destinations/:destinationId/paid-promotion/locations', validate(params, 'params'), validate(locationSearchInput), asyncHandler(async (request, response) => {
    requireStudio(request);
    const { rows: [connection] } = await db.query(
      `SELECT c.token_encrypted
       FROM studio_post_destinations d
       JOIN studio_meta_ads_connections c ON c.company_id = d.company_id AND c.status = 'connected'
         AND (c.expires_at IS NULL OR c.expires_at > now())
       JOIN studio_meta_ad_accounts a ON a.company_id = c.company_id
         AND a.ad_account_id = $6 AND a.selected AND a.account_status = 1 AND a.last_seen_at IS NOT NULL
       WHERE d.company_id = $1 AND d.id = $5 AND d.status = 'approved' AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid'
         AND d.published_at IS NULL AND ${accountAccess}`,
      [request.studio.id, request.auth.sub, request.studio.role === 'company_admin', ['publisher'],
        request.params.destinationId, request.body.adAccountId]
    );
    if (!connection) throw notFound('Paid post, selected ad account, or publisher permission not found');
    try {
      const locations = await searchMetaAdsLocations(decryptToken(connection.token_encrypted, request.studio.id), request.body);
      response.setHeader('Cache-Control', 'no-store');
      response.json({ locations });
    } catch (error) {
      if (!(error instanceof MetaAdsError)) throw error;
      throw new AppError(error.expired ? 409 : 502, 'meta_ads_location_search', error.message);
    }
  }));

  async function resolveTargetLocation(companyId, input) {
    const { rows: [connection] } = await db.query(
      `SELECT c.token_encrypted
       FROM studio_meta_ads_connections c
       JOIN studio_meta_ad_accounts a ON a.company_id = c.company_id AND a.ad_account_id = $2
         AND a.selected AND a.account_status = 1 AND a.last_seen_at IS NOT NULL
       WHERE c.company_id = $1 AND c.status = 'connected' AND (c.expires_at IS NULL OR c.expires_at > now())`,
      [companyId, input.adAccountId]
    );
    if (!connection) throw new AppError(409, 'meta_ads_account_unavailable', 'Select an active, refreshed Meta ad account before choosing a target location.');
    let locations;
    try {
      locations = await searchMetaAdsLocations(decryptToken(connection.token_encrypted, companyId), {
        query: input.locationName, countryCode: input.locationCountryCode,
      });
    } catch (error) {
      if (!(error instanceof MetaAdsError)) throw error;
      throw new AppError(error.expired ? 409 : 502, 'meta_ads_location_validation', error.message);
    }
    const selected = locations.find(({ key, type }) => key === input.locationKey && type === input.locationType);
    if (!selected) throw new AppError(409, 'meta_ads_location_stale', 'Meta no longer returns that location. Search again and choose a current result.');
    return selected;
  }

  router.get('/post-destinations/:destinationId/paid-promotion', validate(params, 'params'), asyncHandler(async (request, response) => {
    requireStudio(request);
    const { rows: [row] } = await db.query(
    `SELECT b.id, b.objective, b.country_code, b.area_name, b.radius_km, b.budget_minor,
              b.currency, b.call_to_action, b.starts_at, b.ends_at, b.ad_account_id,
              b.location_key, b.location_type, b.location_name, b.location_country_code,
                  b.location_country_name, b.location_region, d.version,
                  (SELECT jsonb_build_object('id', a.id, 'approvedBy', a.approved_by,
                     'approvedAt', a.approved_at, 'approvedVersion', a.approved_version,
                     'snapshot', a.approved_snapshot)
                   FROM studio_paid_promotion_approvals a
                   WHERE a.company_id = d.company_id AND a.destination_id = d.id
                     AND a.approved_version = d.version AND a.revoked_at IS NULL) AS current_approval
       FROM studio_post_destinations d
       LEFT JOIN studio_paid_promotion_briefs b ON b.company_id = d.company_id AND b.destination_id = d.id
       WHERE d.company_id = $1 AND d.id = $5 AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid' AND ${accountAccess}`,
      [request.studio.id, request.auth.sub, request.studio.role === 'company_admin', ['editor', 'approver', 'publisher'], request.params.destinationId]
    );
    if (!row) throw notFound('Paid promotion brief not found');
    response.setHeader('Cache-Control', 'no-store');
    response.json({ brief: row.id ? row : null, version: row.version, approval: row.current_approval ?? null });
  }));

  router.post('/post-destinations/:destinationId/paid-promotion/approve', validate(params, 'params'), validate(approvalInput), asyncHandler(async (request, response) => {
    requireStudio(request);
    if (request.studio.role !== 'company_admin') throw new AppError(403, 'forbidden', 'Only an organization admin can record budget approval');
    const { rows: [row] } = await db.query(
      `SELECT d.version, b.objective, b.country_code, b.area_name, b.radius_km, b.budget_minor,
              b.currency, b.call_to_action, b.starts_at, b.ends_at, b.ad_account_id,
              b.location_key, b.location_type, b.location_name, b.location_country_code,
              b.location_country_name, b.location_region,
              a.name AS ad_account_name, a.currency AS ad_account_currency
       FROM studio_post_destinations d
       JOIN studio_paid_promotion_briefs b ON b.company_id = d.company_id AND b.destination_id = d.id
       JOIN studio_meta_ads_connections c ON c.company_id = d.company_id AND c.status = 'connected'
         AND (c.expires_at IS NULL OR c.expires_at > now())
       JOIN studio_meta_ad_accounts a ON a.company_id = d.company_id AND a.ad_account_id = b.ad_account_id
         AND a.selected AND a.account_status = 1 AND a.last_seen_at IS NOT NULL
       WHERE d.company_id = $1 AND d.id = $2 AND d.version = $3 AND d.status = 'approved'
         AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid' AND d.published_at IS NULL
         AND b.location_key IS NOT NULL AND b.location_type IN ('city', 'region')
         AND b.location_country_code = b.country_code
           AND b.currency = a.currency
         AND b.starts_at > now() AND b.ends_at > now()`,
      [request.studio.id, request.params.destinationId, request.body.version]
    );
    if (!row) throw new AppError(409, 'promotion_not_approvable', 'A current paid brief, canonical Meta location, active selected ad account, and future schedule are required. Refresh and save the brief, then try again.');
    const snapshot = {
      objective: row.objective, countryCode: row.country_code, areaName: row.area_name,
      radiusKm: row.radius_km, budgetMinor: String(row.budget_minor), currency: row.currency,
      callToAction: row.call_to_action, startsAt: row.starts_at, endsAt: row.ends_at,
      adAccountId: row.ad_account_id, adAccountName: row.ad_account_name,
      adAccountCurrency: row.ad_account_currency, locationKey: row.location_key,
      locationType: row.location_type, locationName: row.location_name,
      locationCountryCode: row.location_country_code, locationCountryName: row.location_country_name,
      locationRegion: row.location_region,
    };
    const { rows: [approval] } = await db.query(
      `INSERT INTO studio_paid_promotion_approvals
         (company_id, destination_id, approved_by, approved_version, approved_snapshot, acknowledgement)
       VALUES ($1, $2, $3, $4, $5::jsonb,
         'I approve this exact draft plan and its proposed maximum budget; this does not create an ad or authorize a Meta charge.')
       ON CONFLICT (company_id, destination_id, approved_version) DO NOTHING
       RETURNING id, approved_by, approved_at, approved_version, approved_snapshot`,
      [request.studio.id, request.params.destinationId, request.auth.sub, row.version, JSON.stringify(snapshot)]
    );
    if (!approval) {
      const { rows: [existing] } = await db.query(
        `SELECT id, approved_by, approved_at, approved_version, approved_snapshot
         FROM studio_paid_promotion_approvals
         WHERE company_id = $1 AND destination_id = $2 AND approved_version = $3 AND revoked_at IS NULL`,
        [request.studio.id, request.params.destinationId, row.version]
      );
      if (!existing) throw new AppError(409, 'promotion_approval_revoked', 'This exact plan approval was revoked. Edit and save the brief to create a new version before approving again.');
      response.json({ approval: { ...existing, snapshot: existing.approved_snapshot } });
      return;
    }
    response.status(201).json({ approval: { ...approval, snapshot: approval.approved_snapshot } });
  }));

  router.post('/post-destinations/:destinationId/paid-promotion/revoke-approval', validate(params, 'params'), validate(revokeInput), asyncHandler(async (request, response) => {
    requireStudio(request);
    if (request.studio.role !== 'company_admin') throw new AppError(403, 'forbidden', 'Only an organization admin can revoke budget approval');
    const { rows: [approval] } = await db.query(
      `UPDATE studio_paid_promotion_approvals a SET revoked_at = now(), revoked_by = $3, revoke_reason = $4
       FROM studio_post_destinations d
       WHERE a.company_id = $1 AND a.destination_id = $2 AND a.revoked_at IS NULL
         AND a.approved_version = d.version AND d.company_id = a.company_id AND d.id = a.destination_id
       RETURNING a.id, a.revoked_at, a.revoked_by, a.revoke_reason`,
      [request.studio.id, request.params.destinationId, request.auth.sub, request.body.reason]
    );
    if (!approval) throw notFound('Current budget approval not found');
    response.json({ approval });
  }));

  router.put('/post-destinations/:destinationId/paid-promotion', validate(params, 'params'), validate(briefInput), asyncHandler(async (request, response) => {
    requireStudio(request);
    const { destinationId } = request.params;
    const input = request.body;
    const target = [request.studio.id, request.auth.sub, request.studio.role === 'company_admin', ['publisher']];
    if (input.locationKey) {
      const { rows: [destination] } = await db.query(
        `SELECT d.id FROM studio_post_destinations d
         WHERE d.company_id = $1 AND d.id = $5 AND ${accountAccess}
           AND d.status = 'approved' AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid'
           AND d.version = $6 AND d.published_at IS NULL`,
        [...target, destinationId, input.version]
      );
      if (!destination) {
        const { rows } = await db.query(
          `SELECT d.id FROM studio_post_destinations d
           WHERE d.company_id = $1 AND d.id = $5 AND ${accountAccess}`,
          [...target, destinationId]
        );
        if (!rows.length) throw notFound('Post or publisher permission not found');
        throw new AppError(409, 'studio_destination_state', 'This post changed or is not selected for paid promotion. Refresh and try again.');
      }
    }
    const resolvedLocation = input.locationKey ? await resolveTargetLocation(request.studio.id, input) : null;
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const { rows: [destination] } = await client.query(
        `SELECT d.id, d.version FROM studio_post_destinations d
         WHERE d.company_id = $1 AND d.id = $5 AND ${accountAccess}
           AND d.status = 'approved' AND d.ad_delivery IS NULL AND d.promotion_mode = 'paid'
           AND d.version = $6 AND d.published_at IS NULL
         FOR UPDATE OF d`,
        [...target, destinationId, input.version]
      );
      if (!destination) {
        const { rows } = await client.query(
          `SELECT d.id FROM studio_post_destinations d
           WHERE d.company_id = $1 AND d.id = $5 AND ${accountAccess}`,
          [...target, destinationId]
        );
        if (!rows.length) throw notFound('Post or publisher permission not found');
        throw new AppError(409, 'studio_destination_state', 'This post changed or is not selected for paid promotion. Refresh and try again.');
      }
      if (resolvedLocation) {
        const { rows: [activeAccount] } = await client.query(
          `SELECT 1 FROM studio_meta_ad_accounts a
           JOIN studio_meta_ads_connections c ON c.company_id = a.company_id AND c.status = 'connected'
             AND (c.expires_at IS NULL OR c.expires_at > now())
           WHERE a.company_id = $1 AND a.ad_account_id = $2 AND a.selected
             AND a.account_status = 1 AND a.last_seen_at IS NOT NULL FOR SHARE OF a, c`,
          [request.studio.id, input.adAccountId]
        );
        if (!activeAccount) throw new AppError(409, 'meta_ads_account_unavailable', 'The selected Meta ad account changed. Refresh and try again.');
      }
      const nextVersion = input.version + 1;
      const { rows: [brief] } = await client.query(
        `INSERT INTO studio_paid_promotion_briefs
           (company_id, destination_id, objective, country_code, area_name, radius_km, budget_minor, currency,
            call_to_action, starts_at, ends_at, updated_by, ad_account_id, location_key, location_type,
            location_name, location_country_code, location_country_name, location_region)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
         ON CONFLICT (company_id, destination_id) DO UPDATE SET
           objective = EXCLUDED.objective, country_code = EXCLUDED.country_code, area_name = EXCLUDED.area_name,
           radius_km = EXCLUDED.radius_km, budget_minor = EXCLUDED.budget_minor, currency = EXCLUDED.currency,
           call_to_action = EXCLUDED.call_to_action, starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
           updated_by = EXCLUDED.updated_by, ad_account_id = EXCLUDED.ad_account_id,
           location_key = EXCLUDED.location_key, location_type = EXCLUDED.location_type,
           location_name = EXCLUDED.location_name, location_country_code = EXCLUDED.location_country_code,
           location_country_name = EXCLUDED.location_country_name, location_region = EXCLUDED.location_region,
           updated_at = now()
         RETURNING id, objective, country_code, area_name, radius_km, budget_minor, currency,
                   call_to_action, starts_at, ends_at, ad_account_id, location_key, location_type,
                   location_name, location_country_code, location_country_name, location_region`,
        [request.studio.id, destinationId, input.objective, input.countryCode, input.areaName, input.radiusKm,
          input.budgetMinor, input.currency, input.callToAction, input.startsAt, input.endsAt, request.auth.sub,
          resolvedLocation ? input.adAccountId : null, resolvedLocation?.key ?? null, resolvedLocation?.type ?? null,
          resolvedLocation?.name ?? null, resolvedLocation?.countryCode ?? null, resolvedLocation?.countryName ?? null,
          resolvedLocation?.region ?? null]
      );
      await client.query(
        `UPDATE studio_post_destinations SET version = $3, updated_at = now()
         WHERE company_id = $1 AND id = $2`,
        [request.studio.id, destinationId, nextVersion]
      );
      await client.query('COMMIT');
      response.json({ brief, version: nextVersion, status: 'draft' });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }));
}
