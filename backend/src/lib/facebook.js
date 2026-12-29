import { env } from '../config/env.js';
import { mediaUrl, metaAuthorizeUrl } from './instagram.js';

const graph = 'https://graph.facebook.com/v27.0';
const pageId = /^\d{1,40}$/;
const postId = /^\d{1,40}(?:_\d{1,40})?$/;
const pagePermissions = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'];
const publishUnconfirmed = 'Facebook may have received this photo. Check the Page before posting it again.';

export const facebookConfigured = () => Boolean(
  env.STUDIO_META_APP_ID && env.STUDIO_META_APP_SECRET && env.STUDIO_FACEBOOK_CONFIG_ID && env.STUDIO_SOCIAL_TOKEN_KEY
);

export function authorizeFacebookUrl(target) {
  const url = new URL(metaAuthorizeUrl(
    target, env.STUDIO_FACEBOOK_CONFIG_ID, env.STUDIO_FACEBOOK_REDIRECT_URL, 'facebook-state', pagePermissions
  ));
  url.searchParams.set('auth_type', 'rerequest');
  return url.toString();
}

export class FacebookError extends Error {
  constructor(message, { definite = false, expired = false } = {}) {
    super(message);
    this.definite = definite;
    this.expired = expired;
  }
}

async function request(path, { params = {}, token, body } = {}) {
  let response;
  let data;
  try {
    response = await fetch(`${graph}/${path}?${new URLSearchParams(params)}`, {
      method: body ? 'POST' : 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body, redirect: 'error', signal: AbortSignal.timeout(30_000),
    });
    data = await response.json();
  } catch {
    throw new FacebookError(body ? publishUnconfirmed : 'Facebook did not respond.');
  }
  if (response.ok && !data?.error) return data;
  const code = Number(data?.error?.code);
  const definite = response.status >= 400 && response.status < 500 && Boolean(code);
  if (body && !definite) throw new FacebookError(publishUnconfirmed);
  throw new FacebookError(code === 190 ? 'The Facebook Page connection has expired. Reconnect the Page.'
    : `Facebook refused the request${Number.isInteger(code) ? ` (code ${code})` : ''}. Check the Page and publishing permissions.`,
  { definite, expired: code === 190 });
}

export async function connectFacebookPage(code, handle) {
  const credentials = { client_id: env.STUDIO_META_APP_ID, client_secret: env.STUDIO_META_APP_SECRET };
  const auth = await request('oauth/access_token', { params: { ...credentials, code, redirect_uri: env.STUDIO_FACEBOOK_REDIRECT_URL } });
  if (!auth.access_token) throw new FacebookError('Facebook did not return an access token.');
  const longLived = await request('oauth/access_token', { params: {
    ...credentials, grant_type: 'fb_exchange_token', fb_exchange_token: auth.access_token,
  } });
  if (!longLived.access_token) throw new FacebookError('Facebook did not return a long-lived access token.');

  let after;
  const seen = new Set();
  do {
    const { data = [], paging } = await request('me/accounts', {
      token: longLived.access_token, params: { fields: 'id,name,username,access_token,tasks', limit: '100', ...(after ? { after } : {}) },
    });
    const page = data.find((item) => pageId.test(item.id) && (pageId.test(handle) ? item.id === handle : item.username?.toLowerCase() === handle.toLowerCase()));
    if (page) {
      if (!page.access_token || !page.tasks?.some((task) => ['CREATE_CONTENT', 'MANAGE', 'PROFILE_PLUS_CREATE_CONTENT', 'PROFILE_PLUS_FULL_CONTROL'].includes(task))) {
        throw new FacebookError('Your Facebook account needs permission to create content on this Page.');
      }
      return { userId: page.id, username: page.username || page.name || page.id, token: page.access_token };
    }
    after = paging?.next ? paging.cursors?.after : undefined;
    if (seen.has(after)) break;
    seen.add(after);
  } while (after);
  const permissions = await request('me/permissions', { token: longLived.access_token });
  const granted = new Set((permissions.data ?? [])
    .filter(({ status }) => status === 'granted').map(({ permission }) => permission));
  const missing = pagePermissions.filter((permission) => !granted.has(permission));
  if (missing.length) {
    throw new FacebookError(`Facebook did not grant ${missing.join(', ')}. Check the Facebook Page login configuration and approve these permissions.`);
  }
  if (pageId.test(handle)) {
    // Meta supports obtaining a Page token by exact numeric ID with the same authorized user token.
    const page = await request(handle, {
      token: longLived.access_token, params: { fields: 'id,name,access_token' },
    });
    if (page.id === handle && typeof page.access_token === 'string' && page.access_token) {
      return { userId: page.id, username: page.name || page.id, token: page.access_token };
    }
  }
  return null;
}

export async function publishFacebookPhoto({ token, userId, destinationId, caption }) {
  if (!pageId.test(userId)) throw new FacebookError('Reconnect this Facebook Page before publishing.', { definite: true });
  const result = await request(`${userId}/photos`, { token, body: new URLSearchParams({
    url: mediaUrl(destinationId), caption, published: 'true',
  }) });
  if (!postId.test(result.post_id) && !pageId.test(result.id)) throw new FacebookError(publishUnconfirmed);
  const id = postId.test(result.post_id) ? result.post_id : result.id;
  const permalink = pageId.test(result.id) ? `https://www.facebook.com/photo/?fbid=${result.id}` : `https://www.facebook.com/${id}`;
  return { id, permalink };
}

export async function publishFacebookStory({token, userId, destinationId, video}) {
  if (!pageId.test(userId)) throw new FacebookError('Reconnect this Facebook Page.', {definite:true});
  const send = (edge, fields) => request(userId + '/' + edge, {token, body:new URLSearchParams(fields)});
  let result;
  if (video) {
    const start = await send('video_stories', {upload_phase:'start'});
    let uploaded = false;
    try {
      const url = new URL(start.upload_url);
      if (!pageId.test(start.video_id) || url.origin !== 'https://rupload.facebook.com') throw Error();
      const response = await fetch(url, {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(60000),
        headers:{Authorization:'OAuth '+token, file_url:mediaUrl(destinationId)},
      });
      uploaded = response.ok && (await response.json()).success === true;
    } catch { /* Do not log the signed URL or Page token. */ }
    if (!uploaded) throw new FacebookError('Facebook could not upload this Story video.', {definite:true});
    result = await send('video_stories', {upload_phase:'finish',video_id:start.video_id});
  } else {
    const photo = await send('photos', {url:mediaUrl(destinationId),published:'false'});
    if (!pageId.test(photo.id)) throw new FacebookError('Facebook did not return a photo ID.', {definite:true});
    result = await send('photo_stories', {photo_id:photo.id});
  }
  if (result.success !== true || !postId.test(result.post_id))
    throw new FacebookError('Check Facebook before retrying. Story publication was not confirmed.');
  return {id:result.post_id};
}
