import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError } from './errors.js';
import { readReelSource, ReelPreparationError } from './instagram-reel.js';
import { decryptToken } from './instagram.js';
import { getMetaInstagramTestBudget, searchMetaAdsLocations, verifyMetaInstagramIdentity } from './meta-ads.js';

const timing = { scheduledAt: z.iso.datetime({ offset: true }).nullable() };
export const reviewPlan = z.union([
  z.object({ mode: z.literal('organic'), ...timing }).strict(),
  z.object({
    mode: z.enum(['paid','both']), ...timing,
    account: z.string().regex(/^\d+$/), page: z.string().uuid(),
    currency: z.string().regex(/^[A-Z]{3}$/), budgetMinor: z.number().int().positive(),
    query: z.string().trim().min(2).max(80),
    location: z.object({
      key: z.string().max(80), type: z.enum(['city','region']), name: z.string().max(120),
      countryCode: z.string().regex(/^[A-Z]{2}$/), countryName: z.string().max(120),
      region: z.string().max(120).nullable(),
    }),
  }).strict(),
]);

export async function promotionAccess(db, company, account, page = null) {
  const { rows } = await db.query(
    `SELECT a.currency, a.ad_account_id, c.token_encrypted, i.handle, f.id AS page, f.display_name,
            fc.provider_user_id AS page_id, fc.token_encrypted AS page_token
     FROM studio_social_accounts i
     JOIN studio_social_connections ic ON ic.company_id=i.company_id AND ic.account_id=i.id
     JOIN studio_social_accounts f ON f.company_id=i.company_id AND f.platform='facebook'
     JOIN studio_social_connections fc ON fc.company_id=f.company_id AND fc.account_id=f.id
     JOIN studio_meta_ad_accounts a ON a.company_id=i.company_id AND a.selected AND a.account_status=1 AND a.last_seen_at IS NOT NULL
     JOIN studio_meta_ads_connections c ON c.company_id=i.company_id AND 'ads_management'=ANY(c.permissions)
     WHERE i.company_id=$1 AND i.id=$2 AND i.platform='instagram' AND a.ad_account_id=$3
       AND ($4::uuid IS NULL OR f.id=$4) AND ic.status='connected' AND fc.status='connected' AND c.status='connected'
       AND (ic.expires_at IS NULL OR ic.expires_at>now()) AND (fc.expires_at IS NULL OR fc.expires_at>now())
       AND (c.expires_at IS NULL OR c.expires_at>now())`,
    [company, account, env.STUDIO_META_ADS_TEST_ACCOUNT_ID, page]);
  if (!rows.length || !env.STUDIO_META_ADS_TEST_BUDGET_MINOR)
    throw new AppError(409,'ad_setup','Check the Instagram, Facebook Page and Meta ad account connections.');
  const token = decryptToken(rows[0].token_encrypted, company);
  const minimum = await getMetaInstagramTestBudget(token, rows[0].ad_account_id, rows[0].currency);
  if (minimum > env.STUDIO_META_ADS_TEST_BUDGET_MINOR) throw new AppError(409,'ad_limit','Meta minimum exceeds the company spending limit.');
  return { rows, token, minimum };
}

export async function verifyPlan(db, company, account, plan) {
  const { rows:[row], token, minimum } = await promotionAccess(db, company, account, plan.page);
  if (row.currency !== plan.currency || row.ad_account_id !== plan.account || plan.budgetMinor !== minimum)
    throw new AppError(409,'ad_budget','Ad account or budget changed. Refresh the promotion settings.');
  const locations = await searchMetaAdsLocations(token, {query:plan.query, countryCode:plan.location.countryCode});
  if (!locations.some(loc => Object.keys(loc).every(key => loc[key] === plan.location[key])))
    throw new AppError(409,'ad_location','Choose a current Meta location.');
  const actor = await verifyMetaInstagramIdentity(decryptToken(row.page_token,row.page), row.page_id, row.handle);
  return { token, actor, pageId:row.page_id };
}

export function checkPaidReel(media) {
  try {
    const info = readReelSource(media);
    if (info.duration > 90 || !info.tracks.some(t => t.kind === 'vide' && t.codecs.every(codec => ['avc1', 'avc3'].includes(codec)))) {
      throw new ReelPreparationError('Choose an H.264 MP4 between 3 and 90 seconds for a paid Reel.');
    }
  } catch (error) {
    if (!(error instanceof ReelPreparationError)) throw error;
    throw new AppError(400, 'invalid_ad_video', error.message);
  }
}
