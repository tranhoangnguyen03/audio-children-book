import {readPreference, writePreference} from './preferences.js';

const SHELL_CACHE = 'papercraft-shell-v1';
const DATA_CACHE = 'papercraft-catalog-v1';
const STORY_PREFIX = 'papercraft-story-';

let swRegistered = false;
let persistRequested = false;

export function registerPWA() {
  if (swRegistered || !('serviceWorker' in navigator)) return;
  swRegistered = true;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

export function getOfflineMeta(storyId) {
  return readPreference('offline:' + storyId, null);
}

export function isStoryOffline(entry) {
  const meta = getOfflineMeta(entry.id);
  return Boolean(meta && (!entry.version || meta.version === entry.version));
}

function removePreference(key) {
  try { localStorage.removeItem('paperbooks:' + key); } catch {}
}

function collectAudioPaths(story, packagePathname) {
  if (story.audioFiles && typeof story.audioFiles === 'object') {
    const paths = new Set();
    for (const rel of Object.values(story.audioFiles)) {
      paths.add(new URL(rel, location.origin).pathname);
    }
    return [...paths];
  }
  const base = new URL(story.audio || './audio/', new URL(packagePathname, location.origin));
  const paths = [];
  for (let p = 0; p < (story.pages || []).length; p++) {
    for (const lang of ['en', 'vi']) {
      const count = story.pages[p].passages?.[lang]?.length || 0;
      for (let b = 0; b < count; b++) {
        paths.push(new URL(`${lang}-${p}-${b}.mp3`, base).pathname);
      }
    }
  }
  return paths;
}

async function warmShellAndCatalog() {
  try {
    const shell = await caches.open(SHELL_CACHE);
    for (const path of ['/index.html', '/reader.html']) {
      if (!(await shell.match(path))) {
        const res = await fetch(path, { credentials: 'same-origin' });
        if (res.ok && !res.redirected) await shell.put(path, res);
      }
    }
    const data = await caches.open(DATA_CACHE);
    const cat = await fetch('/api/catalog', { credentials: 'same-origin' });
    if (cat.ok && !cat.redirected) await data.put('/api/catalog', cat);
  } catch {}
}

export async function cacheFavoriteStory(entry, onProgress = () => {}) {
  if (!('caches' in window)) return null;
  if (!persistRequested && navigator.storage?.persist) {
    persistRequested = true;
    navigator.storage.persist().catch(() => {});
  }
  await warmShellAndCatalog();

  const packagePath = new URL(entry.package, location.origin).pathname;
  const storyRes = await fetch(packagePath, { credentials: 'same-origin' });
  if (!storyRes.ok) throw new Error('Could not download story package.');
  const story = await storyRes.clone().json();

  const cacheName = STORY_PREFIX + entry.id;
  const cache = await caches.open(cacheName);
  await cache.put(packagePath, storyRes);

  const audioPaths = collectAudioPaths(story, packagePath);
  const keepSet = new Set([packagePath, ...audioPaths]);
  const existing = await cache.keys();
  await Promise.all(
    existing
      .filter(req => !keepSet.has(new URL(req.url).pathname))
      .map(req => cache.delete(req))
  );

  const total = audioPaths.length;
  let done = 0;
  onProgress({ done, total });

  const missing = [];
  for (const path of audioPaths) {
    if (await cache.match(path)) {
      done++;
      onProgress({ done, total });
    } else {
      missing.push(path);
    }
  }

  for (let i = 0; i < missing.length; i += 4) {
    const chunk = missing.slice(i, i + 4);
    await Promise.all(
      chunk.map(async path => {
        const res = await fetch(path, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('Audio clip download failed.');
        await cache.put(path, res);
        done++;
        onProgress({ done, total });
      })
    );
  }

  const meta = { version: entry.version || null, audioCount: total, cachedAt: Date.now() };
  writePreference('offline:' + entry.id, meta);
  return meta;
}

export async function removeOfflineStory(storyId) {
  removePreference('offline:' + storyId);
  if ('caches' in window) {
    await caches.delete(STORY_PREFIX + storyId).catch(() => {});
  }
}

export async function syncFavoriteCaches(catalog, onEntryUpdate = () => {}) {
  if (!navigator.onLine || !catalog?.stories?.length || !('caches' in window)) return;
  for (const entry of catalog.stories) {
    if (!readPreference('favorite:' + entry.id, false)) continue;
    const meta = getOfflineMeta(entry.id);
    const hasBucket = await caches.has(STORY_PREFIX + entry.id);
    if (meta && meta.version === entry.version && hasBucket) continue;
    try {
      onEntryUpdate(entry.id, { status: 'downloading', done: 0, total: 0 });
      await cacheFavoriteStory(entry, progress => {
        onEntryUpdate(entry.id, { status: 'downloading', ...progress });
      });
      onEntryUpdate(entry.id, { status: 'ready' });
    } catch {
      onEntryUpdate(entry.id, { status: 'error' });
    }
  }
}

export async function clearOfflineData() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key && key.startsWith('paperbooks:offline:')) localStorage.removeItem(key);
    }
  } catch {}
  if ('caches' in window) {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(
      keys
        .filter(k => k === DATA_CACHE || k.startsWith(STORY_PREFIX))
        .map(k => caches.delete(k))
    );
  }
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      (navigator.serviceWorker.controller || reg?.active)?.postMessage({ type: 'CLEAR_ALL_OFFLINE' });
    } catch {}
  }
}

export function isIosSafariNotStandalone() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  return isIOS && !standalone && !readPreference('dismissInstallTip', false);
}
