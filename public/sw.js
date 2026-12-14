const SHELL_CACHE = 'papercraft-shell-v3';
const DATA_CACHE = 'papercraft-catalog-v1';
const STORY_PREFIX = 'papercraft-story-';
const TMP_PREFIX = 'papercraft-tmp-';

const SHELL_ASSETS = [
  '/styles.css',
  '/studio.css',
  '/library.js',
  '/reader.js',
  '/scene-clock.js',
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

function clearPrivateCaches() {
  return caches.keys().then(keys =>
    Promise.all(
      keys
        .filter(key => key === DATA_CACHE || key.startsWith(STORY_PREFIX) || key.startsWith(TMP_PREFIX))
        .map(key => caches.delete(key))
    )
  );
}

function ownerDataKey(owner, pathname) {
  return '/_sw/u/' + encodeURIComponent(owner) + pathname;
}

async function getSwOwner() {
  try {
    const data = await caches.open(DATA_CACHE);
    const marker = await data.match('/_sw/owner');
    if (marker) {
      const id = (await marker.text()).trim();
      if (id) return id;
    }
  } catch {}
  return '';
}

async function matchOwnerAsset(pathname) {
  const owner = await getSwOwner();
  if (!owner) return null;
  const prefix = STORY_PREFIX + owner + ':';
  const names = (await caches.keys()).filter(key => key.startsWith(prefix));
  for (const name of names) {
    const cache = await caches.open(name);
    if (!(await cache.match('/_ready'))) continue;
    const hit = await cache.match(pathname);
    if (hit) return hit;
  }
  return null;
}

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
    event.waitUntil(clearPrivateCaches());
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
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || (!match[1] && !match[2])) return cached;
  const buf = await cached.arrayBuffer();
  const size = buf.byteLength;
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

function bestEffortPut(cacheName, key, res) {
  const copy = res.clone();
  caches.open(cacheName).then(cache => cache.put(key, copy)).catch(() => {});
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isBypassPath(url.pathname)) return;

  // Audio clips: cache-first strictly within the active account's completed story buckets.
  if (url.pathname.startsWith('/api/audio/') || (url.pathname.startsWith('/stories/') && url.pathname.endsWith('.mp3'))) {
    event.respondWith(
      matchOwnerAsset(url.pathname).then(cached => {
        if (cached) return serveRangeOrFull(cached, request.headers.get('Range'));
        return fetch(request).then(res => {
          if (res.status === 401 && url.pathname.startsWith('/api/audio/')) void clearPrivateCaches();
          return res;
        });
      })
    );
    return;
  }

  // Story JSON package: network-first; fall back strictly to active account's completed bucket.
  if (url.pathname.startsWith('/api/stories/') || (url.pathname.startsWith('/stories/') && url.pathname.endsWith('.json'))) {
    event.respondWith(
      fetch(request)
        .then(res => {
          if (res.status === 401) void clearPrivateCaches();
          return res;
        })
        .catch(async () => {
          const cached = await matchOwnerAsset(url.pathname);
          if (cached) return cached;
          return new Response(JSON.stringify({ error: 'Offline and story not saved locally.' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          });
        })
    );
    return;
  }

  // Catalog and session identity: network-first; owner-scoped cache prevents cross-tenant mixups.
  if (url.pathname === '/api/catalog' || url.pathname === '/api/me') {
    event.respondWith(
      fetch(request)
        .then(res => {
          if (res.status === 401) {
            void clearPrivateCaches();
          } else if (res.ok && !res.redirected) {
            const owner = res.headers.get('X-Papercraft-User');
            if (owner) bestEffortPut(DATA_CACHE, ownerDataKey(owner, url.pathname), res);
          }
          return res;
        })
        .catch(async () => {
          const owner = await getSwOwner();
          if (owner) {
            const data = await caches.open(DATA_CACHE);
            const cached = await data.match(ownerDataKey(owner, url.pathname));
            if (cached) return cached;
          }
          return new Response(JSON.stringify({ error: 'Offline' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
          });
        })
    );
    return;
  }

  // Bookshelf and reader navigation: network-first; best-effort HTML shell caching.
  const isNav = request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html' || url.pathname === '/reader.html');
  if (isNav) {
    if (url.searchParams.has('share') || url.searchParams.has('preview')) return;
    const canonical = url.pathname === '/' ? '/index.html' : url.pathname;
    event.respondWith(
      fetch(request)
        .then(res => {
          const finalPath = new URL(res.url || request.url).pathname;
          if (res.status === 401 || finalPath === '/login') void clearPrivateCaches();
          else if (res.ok && !res.redirected && res.headers.get('Content-Type')?.includes('text/html')) {
            bestEffortPut(SHELL_CACHE, canonical, res);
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
        .then(res => {
          if (res.ok && !res.redirected) bestEffortPut(SHELL_CACHE, url.pathname, res);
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
