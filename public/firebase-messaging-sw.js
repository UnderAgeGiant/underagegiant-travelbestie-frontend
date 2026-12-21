/* F28 web push. Registered by PushService; no Firebase SDK here (FCM delivers a standard Web Push).
 * Shows every push, tells open tabs to refresh the bell, and opens data.url on click. */
self.addEventListener('push', (event) => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch { /* not JSON: show the default text */ }
  const n = p.notification || {};
  const data = p.data || {};
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    tabs.forEach((t) => t.postMessage({ type: 'tb-push' }));
    await self.registration.showNotification(n.title || data.title || 'TripiLove', {
      body: n.body || data.body || '',
      icon: '/favicon.svg',
      data: { url: data.url || '/' },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data && event.notification.data.url;
  // Only ever an in-app path ('//host' is protocol-relative, so it's excluded too).
  const path = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : '/';
  event.waitUntil(self.clients.openWindow(path));
});
