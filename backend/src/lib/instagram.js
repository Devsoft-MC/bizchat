import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import sharp from 'sharp';
import { env } from '../config/env.js';

const graph = 'https://graph.facebook.com';
const version = 'v27.0';
const stateMinutes = 30;
const mediaMinutes = 60;

export const instagramConfigured = () => Boolean(
  env.STUDIO_META_APP_ID && env.STUDIO_META_APP_SECRET && env.STUDIO_INSTAGRAM_CONFIG_ID && env.STUDIO_SOCIAL_TOKEN_KEY
);

// Each purpose gets its own key, so a signed link can never be used as something else.
const key = (purpose) => createHmac('sha256', Buffer.from(env.STUDIO_SOCIAL_TOKEN_KEY, 'hex')).update(purpose).digest();

function sign(purpose, payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', key(purpose)).update(body).digest('base64url')}`;
}

function readSigned(purpose, value) {
  const [body, signature, extra] = String(value).split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = createHmac('sha256', key(purpose)).update(body).digest();
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  return payload.exp > Date.now() ? payload : null;
}

export function encryptToken(token, accountId) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key('token'), iv).setAAD(Buffer.from(accountId));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decryptToken(value, accountId) {
  const bytes = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key('token'), bytes.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(accountId)).setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}

export function authorizeUrl({ userId, companyId, accountId }) {
  return metaAuthorizeUrl({ userId, companyId, accountId }, env.STUDIO_INSTAGRAM_CONFIG_ID, env.STUDIO_INSTAGRAM_REDIRECT_URL, 'state');
}

export function metaAuthorizeUrl({ userId, companyId, accountId }, configId, redirectUri, purpose, scopes = []) {
  const url = new URL('https://www.facebook.com/dialog/oauth');
  const params = {
    client_id: env.STUDIO_META_APP_ID,
    config_id: configId,
    redirect_uri: redirectUri,
    response_type: 'code',
    prompt: 'login',
    state: sign(purpose, { userId, companyId, accountId, exp: Date.now() + stateMinutes * 60_000 })
  };
  if (scopes.length) params.scope = scopes.join(',');
  url.search = new URLSearchParams(params).toString();
  return url.toString();
}

export const readState = (state) => readSigned('state', state);
export const readFacebookState = (state) => readSigned('facebook-state', state);
export const readMetaAdsState = (state) => readSigned('meta-ads-state', state);
export const mediaUrl = (destinationId) =>
  `${env.STUDIO_PUBLIC_API_URL.replace(/\/$/, '')}/studio-media/${sign('media', { destinationId, exp: Date.now() + mediaMinutes * 60_000 })}`;
export const readMediaToken = (token) => readSigned('media', token);

const messages = {
  2207003: 'Instagram took too long to download the media. Try again.',
  2207004: 'The photo is too large for Instagram.',
  2207005: 'Instagram does not accept this photo format.',
  2207009: 'The photo shape is not accepted. Use between 4:5 portrait and 1.91:1 landscape.',
  2207010: 'The caption is too long, or has more than 30 hashtags or 20 mentions.',
  2207026: 'Instagram does not accept this video format. Use an MP4 with H.264 video and AAC audio.',
  2207042: 'This account has reached Instagram’s daily posting limit. Try again tomorrow.',
  2207050: 'Instagram has restricted this account. Open the Instagram app to resolve it.',
  2207051: 'Instagram blocked this post. Open the Instagram app to check the account.',
  2207052: 'Instagram could not download the media. Try again.'
};
const transientSubcodes = new Set([2207001, 2207003, 2207027, 2207052]);
const transientCodes = new Set([1, 2, 4, 17, 32, 613]);

export class InstagramError extends Error {
  constructor(message, { transient = false, expired = false, unconfirmed = false, detail, rateLimited = false } = {}) {
    super(message);
    Object.assign(this, { transient, expired, unconfirmed, detail, rateLimited });
  }
}

export const mediaError = (subcode) => new InstagramError(messages[subcode] || 'Instagram could not process this media.',
  { transient: transientSubcodes.has(Number(subcode)) });

// Never include a request URL or provider response in an error: both can hold tokens.
async function call(url, options = {}) {
  let response;
  let data;
  try {
    response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(30_000) });
    data = await response.json();
  } catch (error) {
    const code = error.cause?.code ?? error.name;
    const detail = /^[A-Z_][A-Z0-9_]{0,63}$/i.test(code) ? code : 'response_error';
    throw new InstagramError('Instagram did not respond.', { transient: true, unconfirmed: true, detail });
  }
  const error = data?.error;
  if (response.ok && !error && !data?.error_type) return data;
  const code = Number(error?.code);
  const subcode = Number(error?.error_subcode);
  if (code === 190) throw new InstagramError('The Instagram connection has expired. Reconnect the account.', { expired: true });
  throw new InstagramError(messages[subcode] || (code === 10 || (code >= 200 && code < 300)
    ? 'Instagram did not allow this. Reconnect the account and approve every permission.'
    : `Instagram refused the request${code ? ` (code ${code}${subcode ? `/${subcode}` : ''})` : ''}.`), {
    transient: response.status >= 500 || response.status === 429 || error?.is_transient === true
      || transientCodes.has(code) || transientSubcodes.has(subcode),
    unconfirmed: response.status >= 500 || !code,
    rateLimited: response.status === 429 || [4, 17, 32, 613, 80002].includes(code),
    detail: [response.status, code || 0, subcode || 0].join('/')
  });
}

const get = (path, token, params = {}) => call(`${graph}/${path}?${new URLSearchParams(params)}`, {
  headers: { Authorization: `Bearer ${token}` }
});
const post = (path, token, body) => call(`${graph}/${version}/${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify(body)
});

function readId(value) {
  if (!/^\d{1,40}$/.test(String(value ?? ''))) throw new InstagramError('Instagram sent an unexpected response.', { transient: true });
  return String(value);
}

export async function connectWithCode(code, handle) {
  const exchange = new URLSearchParams({
    client_id: env.STUDIO_META_APP_ID, client_secret: env.STUDIO_META_APP_SECRET,
    redirect_uri: env.STUDIO_INSTAGRAM_REDIRECT_URL, code
  });
  const { access_token: token, expires_in: seconds } = await call(`${graph}/${version}/oauth/access_token?${exchange}`);
  if (!token) throw new InstagramError('Instagram did not complete the connection.');
  const { client_business_id: businessId } = await get(`${version}/me`, token, { fields: 'client_business_id' });
  let after;
  do {
    const { data = [], paging } = await get(`${version}/me/assigned_instagram_accounts`, token, {
      fields: 'id,username', limit: '100', ...(after ? { after } : {})
    });
    const account = data.find(({ username }) => username?.toLowerCase() === handle.toLowerCase());
    if (account) return {
      token, userId: readId(account.id), username: account.username, businessId: readId(businessId),
      configId: env.STUDIO_INSTAGRAM_CONFIG_ID,
      expiresAt: Number(seconds) > 0 ? new Date(Date.now() + Number(seconds) * 1000) : null
    };
    const cursor = paging?.next && paging?.cursors?.after;
    after = cursor !== after ? cursor : undefined;
  } while (after);
  return null;
}

export async function createContainer({ token, userId, destinationId, mediaType, caption, story = false }) {
  const url = mediaUrl(destinationId);
  if (story) {
    const field = mediaType === 'video/mp4' ? 'video_url' : 'image_url';
    return readId((await post(`${userId}/media`, token, {media_type:'STORIES', [field]:url})).id);
  }
  const media = mediaType === 'video/mp4' ? { media_type: 'REELS', video_url: url, share_to_feed: true } : { image_url: url };
  return readId((await post(`${userId}/media`, token, { ...media, caption })).id);
}

export async function containerStatus(token, containerId) {
  const { status_code: code, status } = await get(`${version}/${containerId}`, token, { fields: 'status_code,status' });
  return { code, subcode: Number(String(status ?? '').match(/22070\d\d/)?.[0]) || null };
}

export async function publishContainer(token, userId, containerId) {
  const { id } = await post(`${userId}/media_publish`, token, { creation_id: containerId });
  if (!/^\d{1,40}$/.test(String(id ?? ''))) {
    throw new InstagramError('Instagram did not confirm publication.', { transient: true, unconfirmed: true, detail: 'missing_media_id' });
  }
  return String(id);
}

const safeLink = (value) => /^https:\/\/www\.instagram\.com\//.test(String(value ?? '')) ? value : null;

export async function mediaPermalink(token, mediaId) {
  return safeLink((await get(`${version}/${mediaId}`, token, { fields: 'permalink' })).permalink);
}

// Finds a post when Instagram published it but its reply was lost.
export async function findPublished(token, userId, caption, since) {
  const { data = [] } = await get(`${version}/${userId}/media`, token, { fields: 'id,permalink,caption,timestamp', limit: '10' });
  const matches = data.filter((item) => (item.caption ?? '').trim() === caption.trim()
    && Date.parse(item.timestamp) >= new Date(since).getTime() - 2_000);
  const [match] = matches.length === 1 ? matches : [];
  return match ? { id: readId(match.id), permalink: safeLink(match.permalink) } : null;
}

// Instagram accepts JPEG only, up to 1440 pixels wide.
export function instagramJpeg(bytes) {
  return sharp(bytes).rotate().flatten({ background: '#ffffff' }).toColourspace('srgb')
    .resize({ width: 1440, withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
}

// Returns a plain reason when Instagram would refuse the post, so it is caught before the posting time.
export async function instagramProblem({ caption, mediaType, media }) {
  if ((caption.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? []).length > 30) return 'Instagram allows up to 30 hashtags in a caption.';
  if ((caption.match(/(?<![\p{L}\p{N}_.])@[\p{L}\p{N}_.]+/gu) ?? []).length > 20) return 'Instagram allows up to 20 mentions in a caption.';
  if (mediaType === 'video/mp4') return null;
  let size;
  try {
    size = await sharp(media).metadata();
  } catch {
    return 'This photo could not be read. Upload it again.';
  }
  const [width, height] = size.orientation >= 5 ? [size.height, size.width] : [size.width, size.height];
  if (width < 320) return 'Instagram needs a photo at least 320 pixels wide.';
  if (width / height < 0.795 || width / height > 1.915) {
    return 'Instagram needs a photo shaped between 4:5 portrait and 1.91:1 landscape. Crop it and upload it again.';
  }
  return null;
}
