// BrightCampus service worker.
//
// It does one thing: show /offline.html when a page can't be reached.
// Pages, API replies and Next.js data requests hold learners' private details, and
// phones are often shared, so they are never stored here. Only the files listed below are.
const CACHE_NAME = 'brightcampus-offline-v3';
const OFFLINE_URL = '/offline.html';
const OFFLINE_FILES = [OFFLINE_URL, '/icon-192x192.png'];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches
            .open(CACHE_NAME)
            .then((cache) => cache.addAll(OFFLINE_FILES.map((url) => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            // Also removes caches left by earlier versions, which could hold private data.
            const names = await caches.keys();
            await Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)));
            if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
            await self.clients.claim();
        })(),
    );
});

async function pageOrOffline(event) {
    try {
        return (await event.preloadResponse) || (await fetch(event.request));
    } catch {
        return (await caches.match(OFFLINE_URL)) || Response.error();
    }
}

self.addEventListener('fetch', (event) => {
    const { pathname } = new URL(event.request.url);

    if (event.request.mode === 'navigate') {
        event.respondWith(pageOrOffline(event));
    } else if (OFFLINE_FILES.includes(pathname)) {
        event.respondWith(fetch(event.request).catch(async () => (await caches.match(pathname)) || Response.error()));
    }
    // Everything else goes to the network as if there were no service worker.
});
