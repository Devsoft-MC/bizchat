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
      ...(body ? { method: 'POST', body: body instanceof FormData ? body : new URLSearchParams(body) } : {}),
      redirect: 'error', signal: AbortSignal.timeout(body instanceof FormData ? 45_000 : body ? 12_000 : 30_000),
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
        fields: 'id,name,account_status,currency,timezone_name',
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
      token, params: { fields: 'id,name,account_status,currency,timezone_name', limit: '100', ...(after ? { after } : {}) },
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

export function createPausedFacebookBoost(token, run, record) {
  return createPausedCampaign(token, run, run.story_id.split('_')[0], 'facebook',
    { object_story_id: run.story_id }, record);
}

async function createPausedCampaign(token, run, pageId, platform, creative, record) {
  const plan = run.approved_snapshot;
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
    targeting: JSON.stringify({
      geo_locations: targetGeography(plan), publisher_platforms: [platform],
      ...(platform === 'instagram' ? { instagram_positions: ['reels'] } : {}),
    }),
  }, 'ad_set_id');
  const creativeId = await create('adcreatives', { name, ...creative }, 'creative_id');
  await create('ads', {
    name, adset_id: adSetId, creative: JSON.stringify({ creative_id: creativeId }), status: 'PAUSED',
  }, 'ad_id');
}

export async function getMetaInstagramTestBudget(token, accountId, currency) {
  const accountPath = `act_${checkedAdAccountId(accountId)}`;
  const [account, minimums] = await Promise.all([
    request(accountPath, { token, params: { fields: 'account_status,currency' } }),
    request(`${accountPath}/minimum_budgets`, { token, params: { fields: 'currency,min_daily_budget_imp' } }),
  ]);
  if (account.account_status !== 1 || account.currency !== currency) {
    throw new MetaAdsError('The Meta ad account must be active and use the selected currency.');
  }
  const amount = minimums.data?.find(({ currency: code }) => code === currency)?.min_daily_budget_imp;
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 5_000_000_000) {
    throw new MetaAdsError('Meta did not return a usable minimum for this account and currency.');
  }
  return amount;
}

export async function verifyMetaInstagramIdentity(pageToken, pageId, instagramHandle) {
  const page = await request(checkedId(pageId), {
    token: pageToken,
    params: { fields: 'id,instagram_business_account{id,username}' },
  });
  const linked = page.instagram_business_account;
  if (page.id !== pageId || linked?.username?.toLowerCase() !== instagramHandle.replace(/^@/, '').toLowerCase()) {
    throw new MetaAdsError('This Facebook Page must be linked to the Instagram account selected for this ad.');
  }
  return checkedId(linked.id);
}

export async function uploadMetaInstagramAdVideo(token, run, media) {
  const body = new FormData();
  body.set('title', `Nexochat ${run.id}`);
  body.set('source', new Blob([media], { type: 'video/mp4' }), 'studio-ad.mp4');
  const { id } = await request(`act_${checkedAdAccountId(run.ad_account_id)}/advideos`, { token, body });
  return checkedId(id);
}

export async function getMetaAdVideoThumbnail(token, videoId) {
  const id = checkedId(videoId);
  const { status } = await request(id, { token, params: { fields: 'status' } });
  if (status?.video_status === 'error') return { failed: true };
  if (status?.video_status !== 'ready') return {};
  const { data = [] } = await request(`${id}/thumbnails`, { token, params: { fields: 'uri,is_preferred' } });
  const candidates = data.filter(({ uri }) => typeof uri === 'string' && uri.startsWith('https://'));
  const thumbnail = candidates.find(({ is_preferred }) => is_preferred)?.uri ?? candidates[0]?.uri;
  return { thumbnail };
}

export function createPausedInstagramVideoAd(token, run, { caption, thumbnail }, record) {
  return createPausedCampaign(token, run, run.page_id, 'instagram', {
    object_story_spec: JSON.stringify({
      page_id: run.page_id,
      instagram_user_id: run.instagram_user_id,
      video_data: { video_id: run.video_id, image_url: thumbnail, message: caption },
    }),
  }, record);
}

async function verifiedAd(token, accountId, adId, setId, campaignId) {
  const ad = await request(checkedId(adId), { token, params: {
    fields: 'id,account_id,adset_id,campaign_id,effective_status,configured_status,preview_shareable_link',
  } });
  if (ad.id !== adId || ad.account_id !== accountId || ad.adset_id !== setId || ad.campaign_id !== campaignId) throw new MetaAdsError('Meta returned an unexpected ad.');
  return ad;
}

const reportNumber = value => typeof value === 'string' && /^\d{1,16}(\.\d{1,8})?$/.test(value) ? Number(value) : null;

export async function readAdBreakdown(token, accountId, adId, setId, campaignId, dimension) {
  await verifiedAd(token, accountId, adId, setId, campaignId);
  const daily = dimension === 'daily';
  const { data, paging } = await request(adId + '/insights', { token, params: {
    date_preset: 'maximum', fields: 'date_start,reach,impressions', limit: '100',
    ...(daily ? { time_increment: '1' } : { breakdowns: dimension }),
  } });
  if (!Array.isArray(data)) throw new MetaAdsError('Meta returned an invalid breakdown.');
  const rows = data.flatMap(row => {
    const label = daily ? row?.date_start : row?.[dimension];
    if (typeof label !== 'string' || !label.trim()) return [];
    return [{ label: label.slice(0, 100), reach: reportNumber(row.reach), impressions: reportNumber(row.impressions) }];
  });
  rows.sort((a,b) => daily ? a.label.localeCompare(b.label) : (b.impressions ?? 0) - (a.impressions ?? 0));
  return { dimension, rows, partial: Boolean(paging?.next) };
}

export async function readMetaAdReview(token, accountId, adId, setId, campaignId) {
  const ad = await verifiedAd(token, accountId, adId, setId, campaignId);
  let previewUrl = null;
  try {
    const url = new URL(ad.preview_shareable_link);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.searchParams.has('access_token')
      && ['facebook.com', 'www.facebook.com', 'business.facebook.com', 'fb.me', 'www.instagram.com'].includes(url.hostname)) {
      previewUrl = url.href;
    }
  } catch {
    // Meta can omit the preview link while it prepares or reviews the ad.
  }
  const status = (value) => typeof value === 'string' && /^[A-Z_]{1,40}$/.test(value) ? value : null;
  // Keep the verified ad status available when Meta delays or denies a report.
  const [group, report] = await Promise.all([
    request(checkedId(setId), { token, params: {
      fields: 'id,account_id,start_time,end_time,lifetime_budget,budget_remaining',
    } }).catch(() => null),
    request(adId + '/insights', { token, params: {
      date_preset: 'maximum', fields: 'account_currency,impressions,reach,spend,clicks,actions',
    } }).catch(() => null),
  ]);
  const schedule = group?.id === setId && group.account_id === accountId ? group : null;
  const totals = report?.data?.[0];
  const actions = Array.isArray(totals?.actions) ? totals.actions : [];
  const action = name => reportNumber(actions.find(entry => entry?.action_type === name)?.value);
  const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
  return {
    configuredStatus: status(ad.configured_status), effectiveStatus: status(ad.effective_status), previewUrl,
    adId, campaignId, checkedAt: new Date().toISOString(),
    startsAt: date(schedule?.start_time), endsAt: date(schedule?.end_time),
    budgetMinor: reportNumber(schedule?.lifetime_budget), remainingMinor: reportNumber(schedule?.budget_remaining),
    currency: /^[A-Z]{3}$/.test(totals?.account_currency) ? totals.account_currency : null,
    clicks: reportNumber(totals?.clicks), reactions: action('post_reaction'), comments: action('comment'),
    shares: action('post'), videoViews: action('video_view'),
    spend: reportNumber(totals?.spend), reach: reportNumber(totals?.reach), impressions: reportNumber(totals?.impressions),
  };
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

// Only called with IDs returned by the current creation attempt. Keep the campaign off until last.
export async function activateReviewedReel(token, ids, plan) {
  const campaign = checkedId(ids.campaign_id);
  const [sets, ads] = await Promise.all([
    request(campaign + '/adsets', {token,params:{fields:'id,status,lifetime_budget,end_time'}}),
    request(campaign + '/ads', {token,params:{fields:'id,status,adset_id'}}),
  ]);
  const set = sets.data?.[0];
  const ad = ads.data?.[0];
  if (!set || !ad || sets.data.length !== 1 || ads.data.length !== 1 || sets.paging?.next || ads.paging?.next
    || set.id !== ids.ad_set_id || ad.id !== ids.ad_id || ad.adset_id !== set.id
    || set.status !== 'PAUSED' || ad.status !== 'PAUSED' || Number(set.lifetime_budget) !== plan.budgetMinor
    || Math.floor(Date.parse(set.end_time)/1000) !== Math.floor(Date.parse(plan.endsAt)/1000) || Date.parse(plan.endsAt) <= Date.now()) {
    throw new MetaAdsError('Check campaign contents, budget and dates in Ads Manager.');
  }
  for (const id of [ad.id,set.id,campaign]) {
    const result = await request(checkedId(id), {token,body:{status:'ACTIVE'}});
    if (result.success !== true) throw new MetaAdsError('Check activation in Ads Manager.');
  }
}
