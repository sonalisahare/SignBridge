/* Signbridge offline app worker. No camera data is cached or transmitted. */
const CACHE = 'signbridge-pwa-v2.0.5';
const CORE = ['/', '/index.html', '/manifest.webmanifest', '/offline-assets.json', '/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png', '/fonts/InterVariable.woff2', '/hand-preview.webp'];
const STATIC = /\.(png|jpg|jpeg|webp|svg|woff2|mp4|wasm|task|tflite|json|js|css)$/i;

async function notify(message) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  clients.forEach(client => client.postMessage(message));
}

async function cacheRequest(cache, url) {
  try {
    const request = new Request(url, { cache: 'reload' });
    if (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) return true;
    const response = await fetch(request);
    if (response.ok || response.type === 'opaque') { await cache.put(request, response.clone()); return true; }
  } catch (_) {}
  return false;
}

async function cacheShell() {
  const cache = await caches.open(CACHE);
  await Promise.allSettled(CORE.map(url => cacheRequest(cache, url)));
  try {
    const response = await fetch('/index.html', { cache: 'reload' });
    if (response.ok) {
      const html = await response.clone().text();
      await cache.put('/index.html', response.clone());
      await cache.put('/', response.clone());
      const refs = [...html.matchAll(/(?:src|href)="([^"#]+)"/g)].map(match => match[1]).filter(url => url.startsWith('/') && !url.startsWith('//'));
      await Promise.allSettled(refs.map(url => cacheRequest(cache, url)));
    }
  } catch (_) {}
}

async function cacheAll() {
  const cache = await caches.open(CACHE);
  let assets = [];
  try {
    const response = await fetch('/offline-assets.json', { cache: 'no-store' });
    if (response.ok) { await cache.put('/offline-assets.json', response.clone()); assets = (await response.json()).assets || []; }
  } catch (_) {
    const cached = await cache.match('/offline-assets.json', { ignoreVary: true });
    if (cached) assets = (await cached.json()).assets || [];
  }
  const urls = [...new Set([...CORE, ...assets])];
  let done = 0;
  let failed = 0;
  await notify({ type: 'OFFLINE_PROGRESS', done: 0, total: urls.length });
  for (let index = 0; index < urls.length; index += 4) {
    const batch = urls.slice(index, index + 4);
    const results = await Promise.all(batch.map(url => cacheRequest(cache, url)));
    failed += results.filter(result => !result).length;
    done += batch.length;
    await notify({ type: 'OFFLINE_PROGRESS', done, total: urls.length });
  }
  await notify({ type: 'OFFLINE_READY', failed, total: urls.length });
}

async function rangeResponse(request, response) {
  const range = request.headers.get('range');
  if (!range || response.status === 206) return response;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) return response;
  const buffer = await response.arrayBuffer();
  const size = buffer.byteLength;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  const headers = new Headers(response.headers);
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  headers.set('Accept-Ranges', 'bytes');
  return new Response(buffer.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers });
}

self.addEventListener('install', event => {
  event.waitUntil(cacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('signbridge-pwa-') && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
    await notify({ type: 'SW_READY' });
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'CACHE_ALL') event.waitUntil(cacheAll());
  if (event.data?.type === 'CACHE_URLS') {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE);
      const urls = (event.data.urls || []).filter(url => {
        try { const parsed = new URL(url, self.location.origin); return parsed.origin === self.location.origin && !parsed.pathname.includes('/sw.js') && !parsed.pathname.includes('/offline-assets.json'); } catch (_) { return false; }
      });
      await Promise.allSettled(urls.map(url => cacheRequest(cache, url)));
    })());
  }
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname === '/sw.js' || url.pathname === '/offline-assets.json') return;
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) { const cache = await caches.open(CACHE); await cache.put('/index.html', response.clone()); }
        return response;
      } catch (_) {
        const cache = await caches.open(CACHE);
        return (await cache.match('/index.html')) || (await cache.match('/')) || new Response('Signbridge is not cached yet. Connect once to prepare offline access.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }
    })());
    return;
  }
  const devAsset = url.pathname.startsWith('/src/') || url.pathname.startsWith('/@') || url.pathname.startsWith('/node_modules/');
  if (devAsset) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try { const response = await fetch(request); if (response.ok) await cache.put(request, response.clone()); return response; } catch (_) { return (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) || Response.error(); }
    })());
    return;
  }
  if (STATIC.test(url.pathname) || url.pathname.startsWith('/assets/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
      if (cached) return rangeResponse(request, cached);
      try { const response = await fetch(request); if (response.ok && response.status !== 206) await cache.put(request, response.clone()); return response; } catch (_) { return Response.error(); }
    })());
  }
});
