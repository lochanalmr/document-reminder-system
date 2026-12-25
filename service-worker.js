const CACHE_NAME = 'remindme-shell-v3';
const APP_SHELL = [
    './',
    './index.html',
    './styles.css',
    './app.js',
    './config.js',
    './supabase-sync.js',
    './push-notifications.js',
    './manifest.webmanifest',
    './favicon.svg',
    './icons/icon-192.png?v=2',
    './icons/icon-512.png?v=2'
];
const APP_SHELL_PATHS = new Set(APP_SHELL.map((path) => new URL(path, self.location).pathname));

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((cacheNames) => Promise.all(
                cacheNames
                    .filter((cacheName) => cacheName.startsWith('remindme-shell-') && cacheName !== CACHE_NAME)
                    .map((cacheName) => caches.delete(cacheName))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('push', (event) => {
    event.waitUntil((async () => {
        let payload = {};
        try {
            payload = event.data ? event.data.json() : {};
        } catch (error) {
            console.warn('Push notification payload was not valid JSON:', error);
        }

        await self.registration.showNotification(payload.title || 'RemindMe', {
            body: payload.body || 'You have a reminder due today.',
            icon: './icons/icon-192.png?v=2',
            badge: './icons/icon-192.png?v=2',
            tag: payload.tag || undefined,
            data: { url: payload.url || './' }
        });
    })());
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil((async () => {
        const targetUrl = new URL(event.notification.data?.url || './', self.registration.scope);
        if (targetUrl.origin !== self.location.origin) return;

        const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of windows) {
            if (client.url.startsWith(self.location.origin) && 'focus' in client) {
                await client.focus();
                return;
            }
        }

        await self.clients.openWindow(targetUrl.href);
    })());
});

self.addEventListener('fetch', (event) => {
    const requestUrl = new URL(event.request.url);
    if (
        event.request.method !== 'GET'
        || requestUrl.origin !== self.location.origin
        || (!APP_SHELL_PATHS.has(requestUrl.pathname) && event.request.mode !== 'navigate')
    ) return;

    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request)
                .then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        event.waitUntil(
                            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy))
                        );
                    }
                    return response;
                })
                .catch(() => caches.match('./index.html'))
        );
        return;
    }

    event.respondWith(
        fetch(event.request)
            .then((response) => {
                if (response.ok) {
                    const copy = response.clone();
                    event.waitUntil(
                        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy))
                    );
                }
                return response;
            })
            .catch(() => caches.match(event.request))
    );
});
