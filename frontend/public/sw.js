// Service worker for installability AND real background Web Push notifications.
// Always fetches live data and latest app assets from the network so nothing goes stale.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (!event.request.url.startsWith(self.location.origin)) return;
  event.respondWith(fetch(event.request));
});

// Background OS push notification popup (works even when the browser tab is closed!)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'AdsVentures Lab',
    body: 'You have a new notification.',
    url: '/',
    tag: 'avl-push',
  };
  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: parsed.url || payload.url,
        tag: parsed.tag || payload.tag,
      };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/brand/logo.png',
      badge: '/brand/logo.png',
      tag: payload.tag,
      renotify: true,
      silent: false,
      vibrate: [200, 100, 200, 100, 250],
      timestamp: Date.now(),
      data: { url: payload.url },
    })
  );
});

// Focus existing window or open relevant page when user clicks the OS notification popup
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.focus();
          if (targetUrl !== '/' && 'navigate' in client) {
            client.navigate(targetUrl).catch(() => {});
          }
          return undefined;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
