// Activate updated versions of this worker right away so pages use the new code.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

async function reportDelivery(previewId, shown, error) {
  const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });

  for (const client of clientList) {
    client.postMessage({
      type: 'push-received',
      previewId,
      shown,
      permission: self.Notification ? self.Notification.permission : 'unknown',
      error
    });
  }
}

async function handlePush(data) {
  let shown = false;
  let error;

  try {
    await self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icon.png'
    });
    shown = true;
  } catch (showError) {
    error = showError instanceof Error ? showError.message : String(showError);
  }

  if (data.previewId) {
    await reportDelivery(data.previewId, shown, error);
  }
}

self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : { title: 'Daily Cheer', body: 'Your daily quote is ready.' };

  event.waitUntil(handlePush(data));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          return client.focus();
        }
      }

      if (clients.openWindow) {
        return clients.openWindow('/');
      }

      return undefined;
    })
  );
});
