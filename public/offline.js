import {readPreference, writePreference} from './preferences.js';

const SHELL_CACHE = 'papercraft-shell-v1';
const DATA_CACHE = 'papercraft-catalog-v1';
const STORY_PREFIX = 'papercraft-story-';

let swRegistered = false;
let persistRequested = false;
let activeOwner = readPreference('owner', null);
let opCounter = 0;
const activeDownloads = new Map();

function storyBucketPrefix(ownerId, storyId) {
  return `${STORY_PREFIX}${ownerId}:${storyId}:`;
}

function storyBucketName(ownerId, storyId, version) {
  return `${STORY_PREFIX}${ownerId}:${storyId}:${version || 'v1'}`;
}

export function registerPWA() {
  if (swRegistered || !('serviceWorker' in navigator)) return;
  swRegistered = true;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

export function getOfflineMeta(storyId) {
  const meta = readPreference('offline:' + storyId, null);
  if (!meta) return null;
  if (activeOwner && meta.ownerId && meta.ownerId !== activeOwner) return null;
  return meta;
}

export function isStoryOffline(entry) {
  const meta = getOfflineMeta(entry.id);
  return Boolean(meta && (!entry.version || meta.version === entry.version));
}

function removePreference(key) {
  try { localStorage.removeItem('paperbooks:' + key); } catch {}
}

export async function ensureAccountScope(userId) {
  if (!userId) return;
  const previous = readPreference('owner', null);
  if (previous && previous !== userId) {
    await clearOfflineData(true);
  }
  activeOwner = userId;
  writePreference('owner', userId);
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

async function warmShellAndCatalog(signal) {
  try {
    const shell = await caches.open(SHELL_CACHE);
    for (const path of ['/index.html', '/reader.html']) {
      if (signal.aborted) return;
      if (!(await shell.match(path))) {
        const res = await fetch(path, { credentials: 'same-origin', signal });
        if (res.ok && !res.redirected) await shell.put(path, res);
      }
    }
    if (signal.aborted) return;
    const data = await caches.open(DATA_CACHE);
    for (const apiPath of ['/api/catalog', '/api/me']) {
      if (signal.aborted) return;
      const res = await fetch(apiPath, { credentials: 'same-origin', signal });
      if (res.ok && !res.redirected) await data.put(apiPath, res);
    }
  } catch {}
}

function cancelStoryDownload(storyId) {
  const prev = activeDownloads.get(storyId);
  if (prev) {
    prev.controller.abort();
    activeDownloads.delete(storyId);
  }
}

export async function cacheFavoriteStory(entry, onProgress = () => {}) {
  if (!('caches' in window)) return null;
  const ownerId = activeOwner || readPreference('owner', null) || 'admin';
  cancelStoryDownload(entry.id);
  const controller = new AbortController();
  const token = ++opCounter;
  activeDownloads.set(entry.id, { controller, token });
  const isStale = () => controller.signal.aborted || activeDownloads.get(entry.id)?.token !== token || !readPreference('favorite:' + entry.id, false);

  try {
    if (!persistRequested && navigator.storage?.persist) {
      persistRequested = true;
      navigator.storage.persist().catch(() => {});
    }
    await warmShellAndCatalog(controller.signal);
    if (isStale()) return null;

    const packagePath = new URL(entry.package, location.origin).pathname;
    const storyRes = await fetch(packagePath, { credentials: 'same-origin', signal: controller.signal });
    if (!storyRes.ok) throw new Error('Could not download story package.');
    const story = await storyRes.clone().json();
    if (isStale()) return null;

    const targetBucket = storyBucketName(ownerId, entry.id, entry.version);
    const cache = await caches.open(targetBucket);
    await cache.put(packagePath, storyRes);

    const audioPaths = collectAudioPaths(story, packagePath);
    const total = audioPaths.length;
    let done = 0;
    onProgress({ done, total });

    const missing = [];
    for (const path of audioPaths) {
      if (isStale()) return null;
      if ((await cache.match(path)) || (await caches.match(path))) {
        const hit = (await cache.match(path)) || (await caches.match(path));
        if (!(await cache.match(path)) && hit) await cache.put(path, hit.clone());
        done++;
        onProgress({ done, total });
      } else {
        missing.push(path);
      }
    }

    for (let i = 0; i < missing.length; i += 4) {
      if (isStale()) return null;
      const chunk = missing.slice(i, i + 4);
      await Promise.all(
        chunk.map(async path => {
          const res = await fetch(path, { credentials: 'same-origin', signal: controller.signal });
          if (!res.ok) throw new Error('Audio clip download failed.');
          if (isStale()) return;
          await cache.put(path, res);
          done++;
          onProgress({ done, total });
        })
      );
    }

    if (isStale()) return null;
    const meta = { ownerId, version: entry.version || null, audioCount: total, cachedAt: Date.now() };
    writePreference('offline:' + entry.id, meta);

    // Clean up older version buckets only after the complete new version is safely cached.
    const prefix = storyBucketPrefix(ownerId, entry.id);
    const allKeys = await caches.keys();
    await Promise.all(
      allKeys
        .filter(k => (k.startsWith(prefix) && k !== targetBucket) || k === STORY_PREFIX + entry.id)
        .map(k => caches.delete(k))
    );
    return meta;
  } catch (err) {
    if (err?.name === 'AbortError' || controller.signal.aborted) return null;
    throw err;
  } finally {
    if (activeDownloads.get(entry.id)?.token === token) {
      activeDownloads.delete(entry.id);
    }
  }
}

export async function removeOfflineStory(storyId) {
  cancelStoryDownload(storyId);
  removePreference('offline:' + storyId);
  if ('caches' in window) {
    const keys = await caches.keys().catch(() => []);
    const ownerId = activeOwner || readPreference('owner', null) || 'admin';
    const prefix = storyBucketPrefix(ownerId, storyId);
    await Promise.all(
      keys
        .filter(k => k.startsWith(prefix) || k === STORY_PREFIX + storyId)
        .map(k => caches.delete(k))
    );
  }
}

export async function syncFavoriteCaches(catalog, onEntryUpdate = () => {}) {
  if (!navigator.onLine || !catalog?.stories?.length || !('caches' in window)) return;
  const ownerId = activeOwner || readPreference('owner', null) || 'admin';
  for (const entry of catalog.stories) {
    if (!readPreference('favorite:' + entry.id, false)) continue;
    const meta = getOfflineMeta(entry.id);
    const bucket = storyBucketName(ownerId, entry.id, entry.version);
    const hasBucket = await caches.has(bucket);
    if (meta && meta.version === entry.version && hasBucket) continue;
    try {
      onEntryUpdate(entry.id, { status: 'downloading', done: 0, total: 0 });
      const saved = await cacheFavoriteStory(entry, progress => {
        onEntryUpdate(entry.id, { status: 'downloading', ...progress });
      });
      onEntryUpdate(entry.id, { status: saved ? 'ready' : 'cancelled' });
    } catch {
      onEntryUpdate(entry.id, { status: 'error' });
    }
  }
}

export async function clearOfflineData(clearUserPrefs = false) {
  opCounter++;
  for (const id of [...activeDownloads.keys()]) cancelStoryDownload(id);
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith('paperbooks:offline:') ||
        (clearUserPrefs && (key.startsWith('paperbooks:favorite:') || key.startsWith('paperbooks:progress:') || key === 'paperbooks:owner'))
      ) {
        localStorage.removeItem(key);
      }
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
