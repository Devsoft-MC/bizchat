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
  constructor(message, { expired = false } = {}) {
    super(message);
    this.expired = expired;
  }
}

async function request(path, { params = {}, token } = {}) {
  let response;
  let data;
  try {
    const url = new URL(`${graph}/${path}`);
    url.search = new URLSearchParams(params).toString();
    response = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      redirect: 'error', signal: AbortSignal.timeout(30_000),
    });
    data = await response.json();
  } catch {
    throw new MetaAdsError('Meta Ads did not respond. Try connecting again.');
  }
  if (response.ok && !data?.error) return data;
  const code = Number(data?.error?.code);
  throw new MetaAdsError(code === 190
    ? 'The Meta Ads connection has expired. Reconnect the organization.'
    : `Meta did not allow this Ads account request${code ? ` (code ${code})` : ''}. Check the approved Ads permissions and selected business.`,
  { expired: code === 190 });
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
