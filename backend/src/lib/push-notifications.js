import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import webpush from 'web-push';
import { env } from '../config/env.js';

const REVOKED_TOKEN_ERROR_CODES = new Set([
  'messaging/invalid-registration-token',
  'messaging/registration-token-not-registered'
]);

function visibleUnreadCount(value) {
  const count = Number(value || 0);
  if (count <= 0) return 0;
  return Math.min(count, 99);
}

function unreadCountLabel(value) {
  const count = Number(value || 0);
  if (count <= 0) return '';
  return count > 99 ? '99+' : String(count);
}

function parseServiceAccount() {
  const rawJson = env.FCM_SERVICE_ACCOUNT_JSON
    || (env.FCM_SERVICE_ACCOUNT_BASE64
      ? Buffer.from(env.FCM_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8')
      : '');
  if (!rawJson) return null;

  const serviceAccount = JSON.parse(rawJson);
  if (typeof serviceAccount.private_key === 'string') {
    serviceAccount.private_key = serviceAccount.private_key.replace(/\\n/g, '\n');
  }
  return serviceAccount;
}

function getFirebaseMessaging() {
  const serviceAccount = parseServiceAccount();
  if (!serviceAccount) return null;

  const app = getApps()[0] || initializeApp({ credential: cert(serviceAccount) });
  return getMessaging(app);
}

export function pushNotificationsConfigured() {
  return firebasePushConfigured() || webPushConfigured();
}

export function firebasePushConfigured() {
  return Boolean(env.FCM_SERVICE_ACCOUNT_JSON || env.FCM_SERVICE_ACCOUNT_BASE64);
}

export function webPushConfigured() {
  return Boolean(env.WEB_PUSH_PUBLIC_KEY && env.WEB_PUSH_PRIVATE_KEY && env.WEB_PUSH_SUBJECT);
}

export function webPushPublicKey() {
  return webPushConfigured() ? env.WEB_PUSH_PUBLIC_KEY : null;
}

function parseWebSubscription(token) {
  if (typeof token !== 'string' || !token.trim().startsWith('{')) return null;
  try {
    const subscription = JSON.parse(token);
    if (typeof subscription?.endpoint !== 'string'
      || typeof subscription?.keys?.p256dh !== 'string'
      || typeof subscription?.keys?.auth !== 'string') return null;
    return subscription;
  } catch {
    return null;
  }
}

function webPushTopic(data) {
  const identifier = data.callId || data.conversationId || data.meetingId || data.type || 'chatto';
  return String(identifier).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'chatto';
}

export function buildWebPushPayload(notification, data = {}) {
  const incomingCall = data.type === 'incoming_call';
  const unreadLabel = unreadCountLabel(data.unreadCount);
  const body = unreadLabel && !incomingCall ? `${notification.body} (${unreadLabel})` : notification.body;
  return {
    notification: {
      title: notification.title,
      body,
      icon: '/pwa-icon-192.png',
      badge: '/pwa-icon-192.png',
      tag: incomingCall ? `call-${data.callId || 'incoming'}` : `chatto-${data.conversationId || data.meetingId || data.type || 'notification'}`,
      renotify: true,
      requireInteraction: incomingCall,
      silent: false,
      data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value ?? '')])),
      actions: incomingCall
        ? [
          { action: 'open_call', title: 'Open call' },
          { action: 'open_chat', title: 'Message' },
        ]
        : [{ action: 'open_chat', title: 'Open' }],
    },
  };
}

export function buildPushMessage(validTokens, notification, data = {}) {
  const incomingCall = data.type === 'incoming_call';
  const unreadCount = visibleUnreadCount(data.unreadCount);
  const unreadLabel = unreadCountLabel(data.unreadCount);
  const stringData = Object.fromEntries(Object.entries({
    ...data,
    ...(incomingCall ? { title: notification.title, body: notification.body } : {})
  }).map(([key, value]) => [key, String(value ?? '')]));
  const messageNotification = unreadCount > 0 && !incomingCall
    ? { ...notification, body: `${notification.body} (${unreadLabel})` }
    : notification;

  return {
    tokens: validTokens,
    ...(incomingCall ? {} : { notification: messageNotification }),
    data: stringData,
    android: incomingCall ? {
      priority: 'high',
      ttl: 45_000,
      collapseKey: `incoming_call_${stringData.callId}`
    } : {
      priority: 'high',
      notification: {
        channelId: 'messages',
        icon: 'notification_icon',
        sound: 'default',
        visibility: 'public',
        ...(stringData.conversationId ? { tag: `conversation_${stringData.conversationId}` } : {}),
        ...(unreadCount > 0 ? { notificationCount: unreadCount } : {})
      }
    },
    apns: {
      payload: {
        aps: {
          ...(incomingCall ? { alert: notification } : {}),
          sound: incomingCall ? 'incoming_ring.wav' : 'default'
        }
      }
    }
  };
}

export async function sendPushNotifications(tokens, notification, data = {}) {
  const validTokens = [...new Set(tokens.filter(Boolean))];
  if (!validTokens.length) return { sent: 0, failed: 0, skipped: false, invalidTokens: [] };

  const webSubscriptions = validTokens
    .map((token) => ({ token, subscription: parseWebSubscription(token) }))
    .filter((entry) => entry.subscription);
  const webTokens = new Set(webSubscriptions.map((entry) => entry.token));
  const nativeTokens = validTokens.filter((token) => !webTokens.has(token));
  const invalidTokens = [];
  let sent = 0;
  let failed = 0;
  let attempted = false;

  if (nativeTokens.length) {
    const messaging = getFirebaseMessaging();
    if (messaging) {
      attempted = true;
      const result = await messaging.sendEachForMulticast(buildPushMessage(nativeTokens, notification, data));
      sent += result.successCount;
      failed += result.failureCount;
      result.responses.forEach((response, index) => {
        if (response.error?.code && REVOKED_TOKEN_ERROR_CODES.has(response.error.code)) invalidTokens.push(nativeTokens[index]);
      });
    }
  }

  if (webSubscriptions.length && webPushConfigured()) {
    attempted = true;
    webpush.setVapidDetails(env.WEB_PUSH_SUBJECT, env.WEB_PUSH_PUBLIC_KEY, env.WEB_PUSH_PRIVATE_KEY);
    const payload = JSON.stringify(buildWebPushPayload(notification, data));
    const results = await Promise.allSettled(webSubscriptions.map(({ subscription }) => webpush.sendNotification(subscription, payload, {
      TTL: data.type === 'incoming_call' ? 45 : 24 * 60 * 60,
      urgency: 'high',
      topic: webPushTopic(data),
    })));
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        sent += 1;
        return;
      }
      failed += 1;
      if (result.reason?.statusCode === 404 || result.reason?.statusCode === 410) invalidTokens.push(webSubscriptions[index].token);
    });
  }

  return { sent, failed, skipped: !attempted, invalidTokens: [...new Set(invalidTokens)] };
}
