import { z } from 'zod';
import { env } from '../config/env.js';
import { asyncHandler } from '../lib/async-handler.js';
import { AppError, notFound } from '../lib/errors.js';
import { decryptToken } from '../lib/instagram.js';
import { readReelSource, ReelPreparationError } from '../lib/instagram-reel.js';
import {
  createPausedInstagramVideoAd, getMetaAdVideoThumbnail, getMetaInstagramTestBudget,
  MetaAdsError, uploadMetaInstagramAdVideo, verifyMetaInstagramIdentity,
} from '../lib/meta-ads.js';
import { validate } from '../middleware/validate.js';

const path = '/post-destinations/:destinationId/paid-promotion/instagram-video-ad';
const params = z.object({ destinationId: z.string().uuid() });
const input = z.object({
  version: z.number().int().positive(),
  pageAccountId: z.string().uuid().optional(),
  confirmPaused: z.literal(true),
  outsideSpecialAdCategories: z.literal(true),
});
const minimumInput = z.object({ adAccountId: z.string().regex(/^\d{1,40}$/) });

const eligible = `
  SELECT a.id AS approval_id, a.approved_snapshot, b.ad_account_id, b.currency, b.budget_minor,
         d.caption, p.id AS post_id, i.handle AS instagram_handle, ads.token_encrypted,
         f.id AS page_account_id, page.provider_user_id AS page_id, page.token_encrypted AS page_token
  FROM studio_post_destinations d
  JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id AND p.media_type = 'video/mp4'
  JOIN studio_social_accounts i ON i.company_id = d.company_id AND i.id = d.account_id AND i.platform = 'instagram'
  JOIN studio_social_connections ig ON ig.company_id = i.company_id AND ig.account_id = i.id
    AND ig.status = 'connected' AND (ig.expires_at IS NULL OR ig.expires_at > now())
  JOIN studio_social_accounts f ON f.company_id = d.company_id AND f.platform = 'facebook'
  JOIN studio_social_connections page ON page.company_id = f.company_id AND page.account_id = f.id
    AND page.status = 'connected' AND (page.expires_at IS NULL OR page.expires_at > now())
  JOIN studio_paid_promotion_briefs b ON b.company_id = d.company_id AND b.destination_id = d.id
  JOIN studio_paid_promotion_approvals a ON a.company_id = d.company_id AND a.destination_id = d.id
    AND a.approved_version = d.version AND a.revoked_at IS NULL
  JOIN studio_meta_ads_connections ads ON ads.company_id = d.company_id AND ads.status = 'connected'
    AND (ads.expires_at IS NULL OR ads.expires_at > now()) AND 'ads_management' = ANY(ads.permissions)
  JOIN studio_meta_ad_accounts ma ON ma.company_id = d.company_id AND ma.ad_account_id = b.ad_account_id
    AND ma.selected AND ma.account_status = 1 AND ma.last_seen_at IS NOT NULL AND ma.currency = b.currency
  WHERE d.company_id = $1 AND d.id = $2 AND d.version = $3 AND b.ad_account_id = $4
    AND (($5::uuid IS NOT NULL AND f.id = $5) OR ($5::uuid IS NULL AND page.provider_user_id = $6))
    AND d.status = 'approved' AND d.promotion_mode = 'paid' AND d.published_at IS NULL
    AND b.objective = 'awareness' AND b.starts_at > now() AND b.ends_at - b.starts_at = interval '24 hours'
    AND b.location_key IS NOT NULL AND b.location_type IN ('city', 'region') AND b.location_country_code = b.country_code
`;

function metaError(error, code) {
  if (!(error instanceof MetaAdsError)) throw error;
  return new AppError(error.expired ? 409 : 502, code, error.message);
}

export function addStudioInstagramPaidRoutes(router, db, { requireBoostAdmin, readBoost }) {
  router.post(`${path}/minimum-budget`, validate(params, 'params'), validate(minimumInput), asyncHandler(async (request, response) => {
    requireBoostAdmin(request);
    const companyId = request.studio.id;
    const { rows: [account] } = await db.query(
      `SELECT a.currency, c.token_encrypted
       FROM studio_post_destinations d
       JOIN studio_social_accounts s ON s.company_id = d.company_id AND s.id = d.account_id AND s.platform = 'instagram'
       JOIN studio_posts p ON p.company_id = d.company_id AND p.id = d.post_id AND p.media_type = 'video/mp4'
       JOIN studio_meta_ad_accounts a ON a.company_id = d.company_id AND a.ad_account_id = $3
         AND a.selected AND a.account_status = 1 AND a.last_seen_at IS NOT NULL
       JOIN studio_meta_ads_connections c ON c.company_id = a.company_id AND c.status = 'connected'
         AND (c.expires_at IS NULL OR c.expires_at > now())
       WHERE d.company_id = $1 AND d.id = $2 AND d.status = 'approved' AND d.promotion_mode = 'paid' AND d.published_at IS NULL`,
      [companyId, request.params.destinationId, request.body.adAccountId]
    );
    if (!account) throw notFound('Select an active Meta ad account for this Instagram video brief.');
    try {
      const budgetMinor = await getMetaInstagramTestBudget(decryptToken(account.token_encrypted, companyId), request.body.adAccountId, account.currency);
      response.setHeader('Cache-Control', 'no-store');
      response.json({ budgetMinor, currency: account.currency });
    } catch (error) {
      throw metaError(error, 'meta_ads_minimum_budget');
    }
  }));

  router.post(path, validate(params, 'params'), validate(input), asyncHandler(async (request, response) => {
    requireBoostAdmin(request);
    const companyId = request.studio.id;
    const { destinationId } = request.params;
    const { pageAccountId, version } = request.body;
    const accountId = env.STUDIO_META_ADS_TEST_ACCOUNT_ID;
    const cap = env.STUDIO_META_ADS_TEST_BUDGET_MINOR;
    if (!accountId || !cap) throw new AppError(503, 'meta_ads_test_unconfigured', 'A Meta test ad account and test budget limit must be configured.');
    response.setHeader('Cache-Control', 'no-store');
    const current = await readBoost(companyId, destinationId);
    if (current && current.state !== 'processing_video') return response.json({ boost: current });
    if (!current && !pageAccountId) throw new AppError(400, 'page_required', 'Choose the Facebook Page linked to this Instagram account.');

    const key = [companyId, destinationId, version, accountId, current ? null : pageAccountId, current?.page_id ?? null];
    const { rows: [target] } = await db.query(eligible, key);
    if (!target || Number(target.budget_minor) > cap) {
      throw new AppError(409, 'promotion_not_ready', 'Use an approved 24-hour Awareness brief for the selected test account, a verified location, and a connected Facebook Page and Instagram account.');
    }
    const token = decryptToken(target.token_encrypted, companyId);
    let actorId;
    let thumbnail;
    try {
      const [minimum, instagramId] = await Promise.all([
        getMetaInstagramTestBudget(token, accountId, target.currency),
        verifyMetaInstagramIdentity(decryptToken(target.page_token, target.page_account_id), target.page_id, target.instagram_handle),
      ]);
      actorId = instagramId;
      if (Number(target.budget_minor) !== minimum) {
        throw new AppError(409, 'meta_ads_minimum_changed', 'Use the current Meta minimum, then save and approve the new budget.');
      }
      if (current) {
        if (current.instagram_user_id !== actorId || current.approval_id !== target.approval_id) {
          throw new AppError(409, 'promotion_changed', 'The Instagram account or approved brief changed after upload. Review this setup in Ads Manager.');
        }
        const result = await getMetaAdVideoThumbnail(token, current.video_id);
        if (result.failed) {
          await db.query(`UPDATE studio_paid_promotion_runs SET state = 'needs_review', updated_at = now()
            WHERE company_id = $1 AND id = $2 AND state = 'processing_video'`, [companyId, current.id]);
          return response.json({ boost: await readBoost(companyId, destinationId) });
        }
        thumbnail = result.thumbnail;
        if (!thumbnail) return response.status(202).json({ boost: await readBoost(companyId, destinationId) });
      }
    } catch (error) {
      throw metaError(error, 'meta_ads_instagram_preflight');
    }

    let media;
    if (!current) {
      const { rows: [source] } = await db.query(
        'SELECT media FROM studio_posts WHERE company_id = $1 AND id = $2 AND media_type = \'video/mp4\'',
        [companyId, target.post_id]
      );
      if (!source?.media) throw notFound('The approved MP4 is no longer available.');
      media = source.media;
      try {
        const details = readReelSource(media);
        if (details.duration > 90 || !details.tracks.some(({ kind, codecs }) =>
          kind === 'vide' && codecs.every((codec) => ['avc1', 'avc3'].includes(codec)))) {
          throw new ReelPreparationError('Choose an H.264 MP4 between 3 and 90 seconds for this Reels test.');
        }
      } catch (error) {
        if (!(error instanceof ReelPreparationError)) throw error;
        throw new AppError(400, 'invalid_ad_video', error.message);
      }
    }

    // The version, approval and connection must still match immediately before claiming any Meta write.
    const matched = 'approval_id = $7 AND token_encrypted = $8 AND page_token = $9';
    const claim = current
      ? `UPDATE studio_paid_promotion_runs r SET state = 'creating', updated_at = now()
         WHERE r.company_id = $1 AND r.destination_id = $2 AND r.id = $10 AND r.state = 'processing_video'
           AND EXISTS (SELECT 1 FROM eligible WHERE ${matched}) RETURNING r.*`
      : `INSERT INTO studio_paid_promotion_runs
           (company_id, destination_id, approval_id, requested_by, ad_account_id, platform, page_id, instagram_user_id, approved_snapshot)
         SELECT $1, $2, approval_id, $10, ad_account_id, 'instagram', page_id, $11, approved_snapshot
         FROM eligible WHERE ${matched} ON CONFLICT (company_id, destination_id) DO NOTHING RETURNING *`;
    const { rows: [run] } = await db.query(`WITH eligible AS (${eligible}) ${claim}`,
      [...key, target.approval_id, target.token_encrypted, target.page_token,
        ...(current ? [current.id] : [request.auth.sub, actorId])]
    );
    if (!run) {
      const boost = await readBoost(companyId, destinationId);
      if (boost && boost.state !== 'processing_video') return response.json({ boost });
      throw new AppError(409, 'promotion_changed', 'The approved brief or account connection changed. Reload before continuing.');
    }
    try {
      if (!current) {
        const videoId = await uploadMetaInstagramAdVideo(token, run, media);
        await db.query(`UPDATE studio_paid_promotion_runs SET video_id = $3, state = 'processing_video', updated_at = now()
          WHERE company_id = $1 AND id = $2`, [companyId, run.id, videoId]);
      } else {
        await createPausedInstagramVideoAd(token, run, { caption: target.caption, thumbnail }, async (field, id) => {
          if (!['campaign_id', 'ad_set_id', 'creative_id', 'ad_id'].includes(field)) throw new Error('Unknown Meta object field');
          await db.query(`UPDATE studio_paid_promotion_runs SET ${field} = $3, updated_at = now() WHERE company_id = $1 AND id = $2`,
            [companyId, run.id, id]);
        });
        await db.query(`UPDATE studio_paid_promotion_runs SET state = 'created_paused', updated_at = now()
          WHERE company_id = $1 AND id = $2`, [companyId, run.id]);
      }
    } catch (error) {
      await db.query(`UPDATE studio_paid_promotion_runs SET state = 'needs_review', updated_at = now()
        WHERE company_id = $1 AND id = $2`, [companyId, run.id]);
      throw metaError(error, 'meta_ads_instagram_needs_review');
    }
    return response.status(current ? 201 : 202).json({ boost: await readBoost(companyId, destinationId) });
  }));
}
