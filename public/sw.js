const SHELL_CACHE = 'papercraft-shell-v1';
const DATA_CACHE = 'papercraft-catalog-v1';
const STORY_PREFIX = 'papercraft-story-';

const SHELL_ASSETS = [
  '/styles.css',
  '/studio.css',
  '/library.js',
  '/reader.js',
  '/preferences.js',
  '/ui.js',
  '/paper-layers.js',
  '/offline.js',
  '/stories/little-red/scene.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(cache => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key.startsWith('papercraft-shell-') && key !== SHELL_CACHE)
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data?.type === 'CLEAR_ALL_OFFLINE') {
    event.waitUntil(
      caches.keys().then(keys =>
        Promise.all(
          keys
            .filter(key => key === DATA_CACHE || key.startsWith(STORY_PREFIX))
            .map(key => caches.delete(key))
        )
      )
    );
  }
});

function isBypassPath(pathname) {
  return (
    pathname === '/studio.html' ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/reset' ||
    pathname === '/logout' ||
    pathname === '/mcp' ||
    pathname.startsWith('/api/drafts') ||
    pathname.startsWith('/api/admin') ||
    pathname.startsWith('/api/jobs') ||
    pathname.startsWith('/api/versions') ||
    pathname.startsWith('/api/worker') ||
    pathname.startsWith('/api/shared') ||
    pathname.startsWith('/api/studio')
  );
}

async function serveRangeOrFull(cached, rangeHeader) {
  if (!rangeHeader) return cached;
  const buf = await cached.arrayBuffer();
  const size = buf.byteLength;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return cached;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2] || 0));
  const end = match[2] && match[1] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= size) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': cached.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Length': String(end - start + 1),
      'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
      'Accept-Ranges': 'bytes'
    }
  });
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isBypassPath(url.pathname)) return;

  // Audio clips: cache-first across favorited story buckets, supporting Range headers.
  if (url.pathname.startsWith('/api/audio/') || (url.pathname.startsWith('/stories/') && url.pathname.endsWith('.mp3'))) {
    event.respondWith(
      caches.match(url.pathname).then(cached => {
        if (cached) return serveRangeOrFull(cached, request.headers.get('Range'));
        return fetch(request);
      })
    );
    return;
  }

  // Story JSON package: network-first, fallback to cached favorited story bucket.
  if (url.pathname.startsWith('/api/stories/') || (url.pathname.startsWith('/stories/') && url.pathname.endsWith('.json'))) {
    event.respondWith(
      fetch(request).catch(async () => {
        const cached = await caches.match(url.pathname);
        if (cached) return cached;
        return new Response(JSON.stringify({ error: 'Offline and story not saved locally.' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        });
      })
    );
    return;
  }

  // Catalog and session identity: network-first, fallback to DATA_CACHE.
  if (url.pathname === '/api/catalog' || url.pathname === '/api/me') {
    event.respondWith(
      fetch(request)
        .then(async res => {
          if (res.ok && !res.redirected) {
            const cache = await caches.open(DATA_CACHE);
            await cache.put(url.pathname, res.clone());
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(url.pathname);
          if (cached) return cached;
          return new Response(JSON.stringify({ error: 'Offline' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          });
        })
    );
    return;
  }

  // Bookshelf and reader navigation: network-first, store authenticated HTML under canonical path.
  const isNav = request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/reader.html');
  if (isNav) {
    if (url.searchParams.has('share') || url.searchParams.has('preview')) return;
    const canonical = url.pathname === '/' ? '/index.html' : url.pathname;
    event.respondWith(
      fetch(request)
        .then(async res => {
          const finalPath = new URL(res.url || request.url).pathname;
          if (res.ok && !res.redirected && finalPath !== '/login' && res.headers.get('Content-Type')?.includes('text/html')) {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put(canonical, res.clone());
          }
          return res;
        })
        .catch(async () => {
          const shell = await caches.open(SHELL_CACHE);
          const cached = await shell.match(canonical);
          if (cached) return cached;
          return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        })
    );
    return;
  }

  // Shell static assets: network-first updating SHELL_CACHE, fallback to SHELL_CACHE.
  if (SHELL_ASSETS.includes(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then(async res => {
          if (res.ok && !res.redirected) {
            const cache = await caches.open(SHELL_CACHE);
            await cache.put(url.pathname, res.clone());
          }
          return res;
        })
        .catch(async () => {
          const shell = await caches.open(SHELL_CACHE);
          const cached = await shell.match(url.pathname);
          return cached || new Response('Offline', { status: 503 });
        })
    );
  }
});
