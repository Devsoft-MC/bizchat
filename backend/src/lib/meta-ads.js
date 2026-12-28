import { env } from '../config/env.js';
import { metaAuthorizeUrl } from './instagram.js';

const graph = 'https://graph.facebook.com/v27.0';
const idPattern = /^\d{1,40}$/;

export const metaAdsConfigured = () => Boolean(
  env.STUDIO_META_APP_ID && env.STUDIO_META_APP_SECRET && env.STUDIO_META_ADS_CONFIG_ID && env.STUDIO_SOCIAL_TOKEN_KEY
);

export const authorizeMetaAdsUrl = ({ userId, companyId }) => metaAuthorizeUrl(
  { userId, companyId, accountId: 'company' }, env.STUDIO_META_ADS_CONFIG_ID,
  env.STUDIO_META_ADS_REDIRECT_URL, 'meta-ads-state', ['ads_management', 'ads_read']
);

export class MetaAdsError extends Error {
  constructor(message, { expired = false, diagnostics = null } = {}) {
    super(message);
    this.expired = expired;
    this.diagnostics = diagnostics;
  }
}

async function request(path, { params = {}, token, body } = {}) {
  let response;
  let data;
  try {
    const url = new URL(`${graph}/${path}`);
    url.search = new URLSearchParams(params).toString();
    response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      ...(body ? { method: 'POST', body: new URLSearchParams(body) } : {}),
      redirect: 'error', signal: AbortSignal.timeout(body ? 12_000 : 30_000),
    });
    data = await response.json();
  } catch {
    throw new MetaAdsError('Meta Ads did not respond. Try connecting again.');
  }
  if (response.ok && !data?.error) return data;
  const providerError = data?.error;
  const code = Number(providerError?.code);
  const subcode = Number(providerError?.error_subcode);
  const providerMessage = String(providerError?.message ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
  const diagnostics = {
    path,
    status: response.status,
    code: Number.isInteger(code) ? code : null,
    subcode: Number.isInteger(subcode) ? subcode : null,
    fbtraceId: typeof providerError?.fbtrace_id === 'string' ? providerError.fbtrace_id.slice(0, 100) : null,
    message: providerMessage || null,
  };
  console.error('Meta Ads Graph API request failed', diagnostics);
  throw new MetaAdsError(code === 190
    ? 'The Meta Ads connection has expired. Reconnect the organization.'
    : `Meta did not allow this Ads account request${code ? ` (code ${code})` : ''}. Check the approved Ads permissions and selected business.`,
  { expired: code === 190, diagnostics });
}

function checkedId(value) {
  const id = String(value ?? '');
  if (!idPattern.test(id)) throw new MetaAdsError('Meta returned an invalid ad account identifier.');
  return id;
}

function checkedAdAccountId(value) {
  return checkedId(String(value ?? '').replace(/^act_/, ''));
}

export async function connectMetaAds(code) {
  const credentials = { client_id: env.STUDIO_META_APP_ID, client_secret: env.STUDIO_META_APP_SECRET };
  const shortLived = await request('oauth/access_token', {
    params: { ...credentials, code, redirect_uri: env.STUDIO_META_ADS_REDIRECT_URL },
  });
  if (!shortLived.access_token) throw new MetaAdsError('Meta did not return an Ads access token.');
  const longLived = await request('oauth/access_token', {
    params: { ...credentials, grant_type: 'fb_exchange_token', fb_exchange_token: shortLived.access_token },
  });
  if (!longLived.access_token) throw new MetaAdsError('Meta did not return a long-lived Ads access token.');

  const { data: permissions = [] } = await request('me/permissions', { token: longLived.access_token });
  const granted = new Set(permissions.filter(({ status }) => status === 'granted').map(({ permission }) => permission));
  if (!granted.has('ads_management')) {
    throw new MetaAdsError('Meta did not grant ads_management. Enable it in the Login for Business configuration and authorize again.');
  }

  const accounts = [];
  let after;
  const cursors = new Set();
  do {
    const { data = [], paging } = await request('me/adaccounts', {
      token: longLived.access_token,
      params: {
        fields: 'id,name,account_status,currency,timezone_name,business{id,name}',
        limit: '100', ...(after ? { after } : {}),
      },
    });
    for (const item of data) {
      accounts.push({
        id: checkedAdAccountId(item.id),
        name: String(item.name || item.id).slice(0, 120),
        status: Number.isInteger(item.account_status) ? item.account_status : null,
        currency: /^[A-Z]{3}$/.test(item.currency || '') ? item.currency : null,
        timezone: String(item.timezone_name || '').slice(0, 100) || null,
        businessId: item.business?.id ? checkedId(item.business.id) : null,
        businessName: String(item.business?.name || '').slice(0, 120) || null,
      });
    }
    const cursor = paging?.next && paging?.cursors?.after;
    after = cursor && !cursors.has(cursor) && accounts.length < 1000 ? cursor : undefined;
    if (after) cursors.add(after);
  } while (after);

  const { id: userId } = await request('me', { token: longLived.access_token, params: { fields: 'id' } });
  const { access_token: token, expires_in: expiresIn } = longLived;
  return {
    token, userId: checkedId(userId), accounts, permissions: [...granted].filter((permission) => ['ads_management', 'ads_read'].includes(permission)),
    expiresAt: Number(expiresIn) > 0 ? new Date(Date.now() + Number(expiresIn) * 1000) : null,
  };
}

export async function listMetaAdsAccounts(token) {
  const accounts = [];
  let after;
  const cursors = new Set();
  do {
    const { data = [], paging } = await request('me/adaccounts', {
      token, params: { fields: 'id,name,account_status,currency,timezone_name,business{id,name}', limit: '100', ...(after ? { after } : {}) },
    });
    for (const item of data) {
      accounts.push({
        id: checkedAdAccountId(item.id), name: String(item.name || item.id).slice(0, 120),
        status: Number.isInteger(item.account_status) ? item.account_status : null,
        currency: /^[A-Z]{3}$/.test(item.currency || '') ? item.currency : null,
        timezone: String(item.timezone_name || '').slice(0, 100) || null,
        businessId: item.business?.id ? checkedId(item.business.id) : null,
        businessName: String(item.business?.name || '').slice(0, 120) || null,
      });
    }
    const cursor = paging?.next && paging?.cursors?.after;
    after = cursor && !cursors.has(cursor) && accounts.length < 1000 ? cursor : undefined;
    if (after) cursors.add(after);
  } while (after);
  return accounts;
}

export async function searchMetaAdsLocations(token, { query, countryCode }) {
  const { data = [] } = await request('search', {
    token,
    params: {
      type: 'adgeolocation',
      location_types: JSON.stringify(['city', 'region']),
      q: query,
      country_code: countryCode,
      limit: '20',
    },
  });
  return data.flatMap((item) => {
    const key = String(item.key ?? '');
    const type = item.type;
    const countryName = String(item.country_name ?? '').trim().slice(0, 120);
    if (!['city', 'region'].includes(type) || !/^[\w:-]{1,80}$/.test(key)
      || String(item.country_code ?? '').toUpperCase() !== countryCode || !countryName) return [];
    const name = String(item.name ?? '').trim().slice(0, 120);
    if (!name) return [];
    return [{
      key, type, name,
      countryCode,
      countryName,
      region: String(item.region ?? '').trim().slice(0, 120) || null,
    }];
  });
}

function targetGeography({ locationType, locationKey, radiusKm }) {
  const location = { key: locationKey };
  if (locationType === 'city' && radiusKm != null) {
    Object.assign(location, { radius: radiusKm, distance_unit: 'kilometer' });
  }
  return locationType === 'city' ? { cities: [location] } : { regions: [location] };
}

export async function estimateMetaAdsAudience(token, { accountId, platform, objective, ...location }) {
  const optimization = { awareness: 'REACH', traffic: 'LINK_CLICKS', engagement: 'POST_ENGAGEMENT', leads: 'LEAD_GENERATION', sales: 'OFFSITE_CONVERSIONS' };
  const { data } = await request(`act_${checkedAdAccountId(accountId)}/delivery_estimate`, {
    token,
    params: {
      optimization_goal: optimization[objective],
      fields: 'estimate_ready,estimate_mau_lower_bound,estimate_mau_upper_bound',
      targeting_spec: JSON.stringify({
        geo_locations: targetGeography(location),
        publisher_platforms: [platform],
      }),
    },
  });
  const estimate = data?.[0];
  const lower = estimate?.estimate_mau_lower_bound;
  const upper = estimate?.estimate_mau_upper_bound;
  return estimate?.estimate_ready === true && Number.isSafeInteger(lower) && Number.isSafeInteger(upper)
    && lower >= 0 && upper >= lower ? { lower, upper } : null;
}

export async function verifyMetaFacebookBoost(token, { accountId, currency, storyId }) {
  const [account, story] = await Promise.all([
    request(`act_${checkedAdAccountId(accountId)}`, { token, params: { fields: 'account_status,currency' } }),
    request(storyId, { token, params: { fields: 'id,is_published' } }),
  ]);
  if (account.account_status !== 1 || account.currency !== currency) {
    throw new MetaAdsError('The Meta ad account must be active and use the currency approved in Studio.');
  }
  if (story.id !== storyId || story.is_published !== true) {
    throw new MetaAdsError('Choose a published Facebook Page post that this Meta connection can access.');
  }
}

export async function createPausedFacebookBoost(token, run, record) {
  const plan = run.approved_snapshot;
  const pageId = run.story_id.split('_')[0];
  const name = `Nexochat ${run.id}`;
  async function create(edge, body, field) {
    const { id } = await request(`act_${checkedAdAccountId(run.ad_account_id)}/${edge}`, { token, body });
    const createdId = checkedId(id);
    await record(field, createdId);
    return createdId;
  }
  const campaignId = await create('campaigns', {
    name, objective: 'OUTCOME_AWARENESS', status: 'PAUSED',
    special_ad_categories: '[]', is_adset_budget_sharing_enabled: 'false',
  }, 'campaign_id');
  const adSetId = await create('adsets', {
    name, campaign_id: campaignId, status: 'PAUSED', optimization_goal: 'REACH', billing_event: 'IMPRESSIONS',
    bid_strategy: 'LOWEST_COST_WITHOUT_CAP', lifetime_budget: plan.budgetMinor,
    start_time: new Date(plan.startsAt).toISOString(), end_time: new Date(plan.endsAt).toISOString(),
    promoted_object: JSON.stringify({ page_id: pageId }),
    targeting: JSON.stringify({ geo_locations: targetGeography(plan), publisher_platforms: ['facebook'] }),
  }, 'ad_set_id');
  const creativeId = await create('adcreatives', { name, object_story_id: run.story_id }, 'creative_id');
  await create('ads', {
    name, adset_id: adSetId, creative: JSON.stringify({ creative_id: creativeId }), status: 'PAUSED',
  }, 'ad_id');
}

export async function readMetaCampaignInsights(token, accountId, { period, after }) {
  const { data, paging } = await request(`act_${checkedAdAccountId(accountId)}/insights`, {
    token,
    params: {
      level: 'campaign', date_preset: period, limit: '25',
      fields: 'campaign_id,campaign_name,account_currency,impressions,reach,clicks,spend',
      ...(after ? { after } : {}),
    },
  });
  if (!Array.isArray(data)) throw new MetaAdsError('Meta returned an invalid campaign report.');
  const metric = (value) => typeof value === 'string' && /^\d{1,20}(\.\d{1,8})?$/.test(value) ? value : null;
  const campaigns = data.filter((row) => row && idPattern.test(row.campaign_id)).map((row) => ({
    id: row.campaign_id,
    name: String(row.campaign_name || row.campaign_id).slice(0, 200),
    currency: /^[A-Z]{3}$/.test(row.account_currency) ? row.account_currency : null,
    impressions: metric(row.impressions),
    reach: metric(row.reach),
    clicks: metric(row.clicks),
    spend: metric(row.spend),
  }));
  const cursor = paging?.cursors?.after;
  return { campaigns, next: paging?.next && typeof cursor === 'string' && cursor.length <= 2048 && cursor !== after ? cursor : null };
}
