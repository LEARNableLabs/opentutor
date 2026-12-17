// Review reminders (#593): show the push the daily job sends, and open the tutor when tapped.
// Nothing is cached here; the service worker exists only to receive push.
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === 'string' ? data.title : 'Time for a quick review';
  const url = typeof data.url === 'string' && data.url.startsWith('/') && !data.url.startsWith('//') ? data.url : '/learn.html';
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === 'string' ? data.body : '',
    icon: '/logo-256.png',
    tag: 'review-reminder',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/learn.html';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((w) => new URL(w.url).pathname === '/learn.html');
    if (open) {
      await open.focus();
      return open.navigate?.(url);
    }
    return self.clients.openWindow(url);
  })());
});
