/* ShweTatar Dynamic Notification Center Service Worker */

self.addEventListener('install', (event) => {
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
    if (!event.data) {
        return;
    }

    let payload = {};
    try {
        payload = event.data.json();
    } catch (e) {
        payload = {
            title: 'Order Notification',
            body: event.data.text(),
            url: '/notifications',
        };
    }

    const title = payload.title || 'Order Alert';
    const options = {
        body: payload.body || 'You have stuck orders requiring action.',
        icon: payload.icon || '/images/logo.png',
        badge: payload.badge || '/images/logo.png',
        tag: payload.tag || 'order-stuck-alert',
        renotify: true,
        requireInteraction: false,
        data: {
            url: payload.url || '/notifications',
        },
    };

    event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();

    const targetUrl = (event.notification.data && event.notification.data.url) || '/notifications';
    const absoluteTarget = new URL(targetUrl, self.location.origin).href;

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
                if ('focus' in client) {
                    if ('navigate' in client) {
                        client.navigate(absoluteTarget);
                    }
                    return client.focus();
                }
            }
            if (self.clients.openWindow) {
                return self.clients.openWindow(absoluteTarget);
            }
            return undefined;
        })
    );
});
