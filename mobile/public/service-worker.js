const CACHE_NAME = 'nexochat-app-shell-v3';
const APP_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/pwa-icon-192.png',
  '/pwa-icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/') || url.pathname.startsWith('/bizchat/socket.io/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put('/', response.clone()));
          return response;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  if (url.pathname.startsWith('/_expo/static/') || APP_SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((response) => {
        if (response.ok) caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone()));
        return response;
      }))
    );
  }
});

function notificationUrl(data = {}, action = '') {
  const url = new URL('/', self.location.origin);
  url.searchParams.set('chattoNotification', '1');
  ['companyId', 'companyName', 'conversationId', 'callId', 'meetingId', 'type'].forEach((key) => {
    if (data[key]) url.searchParams.set(key, String(data[key]));
  });
  if (action) url.searchParams.set('notificationAction', action);
  return url.toString();
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    let payload = {};
    try {
      payload = event.data?.json() || {};
    } catch {
      payload = { notification: { title: 'Nexochat', body: event.data?.text() || 'New activity' } };
    }
    const notification = payload.notification || payload;
    const data = notification.data || payload.data || {};
    const visibleClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const visibleClient = visibleClients.find((client) => client.visibilityState === 'visible');
    if (visibleClient) {
      visibleClient.postMessage({ type: 'CHATTO_PUSH_RECEIVED', data });
      return;
    }
    await self.registration.showNotification(notification.title || 'Nexochat', {
      body: notification.body || 'New activity',
      icon: notification.icon || '/pwa-icon-192.png',
      badge: notification.badge || '/pwa-icon-192.png',
      tag: notification.tag,
      renotify: Boolean(notification.renotify),
      requireInteraction: Boolean(notification.requireInteraction),
      silent: Boolean(notification.silent),
      actions: notification.actions || [],
      data,
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const action = event.action || (data.type === 'incoming_call' ? 'open_call' : 'open_chat');
  const targetUrl = notificationUrl(data, action);
  event.waitUntil((async () => {
    const windowClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windowClients.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) {
      existing.postMessage({ type: 'CHATTO_NOTIFICATION_OPEN', data: { ...data, notificationAction: action } });
      await existing.focus();
      return;
    }
    await self.clients.openWindow(targetUrl);
  })());
});
