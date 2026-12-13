import {readPreference, writePreference} from './preferences.js';

const SHELL_CACHE = 'papercraft-shell-v1';
const DATA_CACHE = 'papercraft-catalog-v1';
const STORY_PREFIX = 'papercraft-story-';
const TMP_PREFIX = 'papercraft-tmp-';

let swRegistered = false;
let persistRequested = false;
let activeOwner = readPreference('owner', null);
let scopeLoggedOutAt = Number(readPreference('loggedOutAt', 0)) || 0;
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
  return Boolean(meta);
}

function removePreference(key) {
  try { localStorage.removeItem('paperbooks:' + key); } catch {}
}

async function syncSwOwner(userId) {
  if (!('caches' in window)) return;
  try {
    const data = await caches.open(DATA_CACHE);
    await data.put('/_sw/owner', new Response(userId || ''));
  } catch {}
}

export function markLoggingOut(active) {
  if (active) writePreference('loggingOut', Date.now());
  else removePreference('loggingOut');
}

export function isExplicitSignOut(sessionLoggedOutAt = scopeLoggedOutAt) {
  const at = Number(readPreference('loggedOutAt', 0)) || 0;
  const inflight = Number(readPreference('loggingOut', 0)) || 0;
  return readPreference('signedOutClean', false) === true || at > sessionLoggedOutAt || (inflight > 0 && Date.now() - inflight < 15000);
}

export async function ensureAccountScope(userId) {
  if (!userId) return false;
  const previous = readPreference('owner', null);
  let changed = false;
  if (previous && previous !== userId) {
    await clearOfflineData(true);
    changed = true;
  }
  activeOwner = userId;
  writePreference('owner', userId);
  removePreference('signedOutClean');
  const inflight = Number(readPreference('loggingOut', 0)) || 0;
  if (changed || (inflight > 0 && Date.now() - inflight >= 15000)) {
    removePreference('loggingOut');
  }
  scopeLoggedOutAt = Number(readPreference('loggedOutAt', 0)) || 0;
  await syncSwOwner(userId);
  return changed;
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

async function warmShellAndCatalog(signal, ownerId, isStale = () => signal?.aborted) {
  const shell = await caches.open(SHELL_CACHE);
  for (const path of ['/index.html', '/reader.html']) {
    if (signal.aborted || isStale()) return;
    if (!(await shell.match(path))) {
      const res = await fetch(path, { credentials: 'same-origin', signal });
      if (res.status === 401) await handleUnauthorized();
      if (!res.ok || res.redirected) throw new Error('Could not save offline reader shell.');
      if (isStale()) return;
      await shell.put(path, res);
    }
  }
  const data = await caches.open(DATA_CACHE);
  for (const apiPath of ['/api/catalog', '/api/me']) {
    if (signal.aborted || isStale()) return;
    const key = '/_sw/u/' + encodeURIComponent(ownerId) + apiPath;
    try {
      const res = await fetch(apiPath, { credentials: 'same-origin', signal });
      if (res.status === 401) await handleUnauthorized();
      const resOwner = res.headers.get('X-Papercraft-User');
      if (res.ok && !res.redirected && resOwner && resOwner === ownerId) {
        if (isStale()) return;
        await data.put(key, res);
        if (isStale()) {
          await caches.delete(DATA_CACHE).catch(() => {});
          return;
        }
      }
    } catch (err) {
      if (err?.message === 'Authentication required.') throw err;
    }
    if (isStale()) return;
    if (apiPath === '/api/catalog' && !(await data.match(key))) {
      throw new Error('Could not save offline bookshelf.');
    }
  }
}

function cancelStoryDownload(storyId) {
  const prev = activeDownloads.get(storyId);
  if (prev) {
    prev.controller.abort();
    activeDownloads.delete(storyId);
  }
}

export function cancelAllDownloads() {
  opCounter++;
  for (const id of [...activeDownloads.keys()]) cancelStoryDownload(id);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (
      event.key === null ||
      event.key === 'paperbooks:loggedOutAt' ||
      event.key === 'paperbooks:loggingOut' ||
      event.key === 'paperbooks:signedOutClean' ||
      event.key === 'paperbooks:owner'
    ) {
      cancelAllDownloads();
    }
  });
}

function withStoryLock(storyId, fn) {
  if (navigator.locks?.request) return navigator.locks.request('papercraft-offline:' + storyId, fn);
  return fn();
}

async function handleUnauthorized() {
  if (!isExplicitSignOut(scopeLoggedOutAt)) await clearOfflineData(true);
  location.href = '/login';
  throw new Error('Authentication required.');
}

export async function cacheFavoriteStory(entry, onProgress = () => {}) {
  if (!('caches' in window)) return null;
  const ownerId = activeOwner || readPreference('owner', null);
  if (!ownerId) return null;
  const startLoggedOutAt = Number(readPreference('loggedOutAt', 0)) || scopeLoggedOutAt;
  cancelStoryDownload(entry.id);
  const controller = new AbortController();
  const token = ++opCounter;
  activeDownloads.set(entry.id, { controller, token });
  const isStale = () => {
    const currentOwner = readPreference('owner', null);
    const currentLoggedOutAt = Number(readPreference('loggedOutAt', 0)) || 0;
    const inflightLogout = Number(readPreference('loggingOut', 0)) || 0;
    return (
      controller.signal.aborted ||
      activeDownloads.get(entry.id)?.token !== token ||
      !readPreference('favorite:' + entry.id, false) ||
      (activeOwner && activeOwner !== ownerId) ||
      currentOwner !== ownerId ||
      currentLoggedOutAt !== startLoggedOutAt ||
      readPreference('signedOutClean', false) === true ||
      (inflightLogout > 0 && Date.now() - inflightLogout < 15000)
    );
  };
  let tmpBucket = null, targetBucket = null, committed = false;

  try {
    if (isStale()) return null;
    if (!persistRequested && navigator.storage?.persist) {
      persistRequested = true;
      navigator.storage.persist().catch(() => {});
    }
    await warmShellAndCatalog(controller.signal, ownerId, isStale);
    if (isStale()) return null;

    const packagePath = new URL(entry.package, location.origin).pathname;
    const storyRes = await fetch(packagePath, { credentials: 'same-origin', signal: controller.signal });
    if (storyRes.status === 401) await handleUnauthorized();
    if (!storyRes.ok) throw new Error('Could not download story package.');
    const story = await storyRes.clone().json();
    if (isStale()) return null;

    const actualVersion = story.version || entry.version || 'v1';
    const attemptId = crypto.randomUUID?.() || Math.random().toString(36).slice(2);
    tmpBucket = `${TMP_PREFIX}${ownerId}:${entry.id}:${attemptId}`;
    const tmpCache = await caches.open(tmpBucket);
    await tmpCache.put(packagePath, storyRes);

    const audioPaths = collectAudioPaths(story, packagePath);
    const total = audioPaths.length;
    let done = 0;
    onProgress({ done, total });

    const existingPrefix = storyBucketPrefix(ownerId, entry.id);
    const existingCaches = (await caches.keys()).filter(k => k.startsWith(existingPrefix));
    const missing = [];
    for (const path of audioPaths) {
      if (isStale()) return null;
      let hit = null;
      for (const name of existingCaches) {
        const c = await caches.open(name);
        hit = await c.match(path);
        if (hit) break;
      }
      if (hit) {
        await tmpCache.put(path, hit.clone());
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
          if (res.status === 401) await handleUnauthorized();
          if (!res.ok) throw new Error('Audio clip download failed.');
          if (isStale()) return;
          await tmpCache.put(path, res);
          done++;
          onProgress({ done, total });
        })
      );
    }

    if (isStale()) return null;

    // Publish into the searchable bucket ONLY once package + all MP3 clips + /_ready sentinel are complete.
    targetBucket = storyBucketName(ownerId, entry.id, actualVersion);
    const meta = await withStoryLock(entry.id, async () => {
      if (isStale()) return null;
      const finalCache = await caches.open(targetBucket);
      const wasReady = Boolean(await finalCache.match('/_ready'));
      if (wasReady) {
        if (isStale()) return null;
        committed = true;
      } else {
        try {
          const stagedReqs = await tmpCache.keys();
          for (const req of stagedReqs) {
            if (isStale()) return null;
            const match = await tmpCache.match(req);
            if (match) await finalCache.put(req, match);
          }
          if (isStale()) return null;
          await finalCache.put('/_ready', new Response('1'));
          if (isStale()) {
            await caches.delete(targetBucket).catch(() => {});
            return null;
          }
          committed = true;
        } finally {
          if (!committed && !wasReady) {
            await caches.delete(targetBucket).catch(() => {});
          }
        }
      }
      if (isStale()) {
        if (!wasReady) await caches.delete(targetBucket).catch(() => {});
        return null;
      }
      const nextMeta = { ownerId, version: actualVersion, audioCount: total, cachedAt: Date.now() };
      writePreference('offline:' + entry.id, nextMeta);
      const allKeys = await caches.keys();
      await Promise.all(
        allKeys
          .filter(k => (k.startsWith(existingPrefix) && k !== targetBucket) || k === STORY_PREFIX + entry.id)
          .map(k => caches.delete(k))
      );
      if (isStale()) {
        removePreference('offline:' + entry.id);
        await caches.delete(targetBucket).catch(() => {});
        return null;
      }
      return nextMeta;
    });
    return meta;
  } catch (err) {
    if (err?.name === 'AbortError' || controller.signal.aborted) return null;
    throw err;
  } finally {
    if (tmpBucket) await caches.delete(tmpBucket).catch(() => {});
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
        .filter(k => k.startsWith(prefix) || k.startsWith(`${TMP_PREFIX}${ownerId}:${storyId}:`) || k === STORY_PREFIX + storyId)
        .map(k => caches.delete(k))
    );
  }
}

export async function syncFavoriteCaches(catalog, onEntryUpdate = () => {}) {
  if (!navigator.onLine || !catalog || !Array.isArray(catalog.stories) || !('caches' in window)) return;
  const ownerId = activeOwner || readPreference('owner', null);
  if (!ownerId) return;
  const startLoggedOutAt = Number(readPreference('loggedOutAt', 0)) || scopeLoggedOutAt;
  const sessionChanged = () => {
    const inflightLogout = Number(readPreference('loggingOut', 0)) || 0;
    return (
      (activeOwner && activeOwner !== ownerId) ||
      readPreference('owner', null) !== ownerId ||
      (Number(readPreference('loggedOutAt', 0)) || 0) !== startLoggedOutAt ||
      readPreference('signedOutClean', false) === true ||
      (inflightLogout > 0 && Date.now() - inflightLogout < 15000)
    );
  };
  if (sessionChanged()) return;
  const liveIds = new Set(catalog.stories.map(entry => entry.id));
  const staleIds = new Set();
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith('paperbooks:offline:')) {
        const id = key.slice('paperbooks:offline:'.length);
        if (id && !liveIds.has(id)) staleIds.add(id);
      }
    }
  } catch {}
  const ownerPrefix = `${STORY_PREFIX}${ownerId}:`;
  const allKeys = await caches.keys().catch(() => []);
  for (const k of allKeys) {
    if (k.startsWith(ownerPrefix)) {
      const rest = k.slice(ownerPrefix.length);
      const id = rest.split(':')[0];
      if (id && !liveIds.has(id)) staleIds.add(id);
    }
  }
  for (const id of staleIds) {
    if (sessionChanged()) return;
    await removeOfflineStory(id);
  }
  for (const entry of catalog.stories) {
    if (sessionChanged()) return;
    if (!readPreference('favorite:' + entry.id, false)) continue;
    const meta = getOfflineMeta(entry.id);
    const bucket = storyBucketName(ownerId, entry.id, meta?.version || entry.version);
    const hasBucket = await caches.has(bucket);
    const hasReady = hasBucket && !!(await (await caches.open(bucket)).match('/_ready'));
    if (meta && meta.version === entry.version && hasReady) continue;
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
  cancelAllDownloads();
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith('paperbooks:offline:') ||
        key.startsWith('studio-edit-pending:') ||
        key === 'paperbooks:loggingOut' ||
        (clearUserPrefs && (key.startsWith('paperbooks:favorite:') || key.startsWith('paperbooks:progress:') || key === 'paperbooks:owner' || key === 'paperbooks:signedOutClean'))
      ) {
        localStorage.removeItem(key);
      }
    }
  } catch {}
  if (!clearUserPrefs) writePreference('signedOutClean', true);
  writePreference('loggedOutAt', Date.now());
  if ('caches' in window) {
    const keys = await caches.keys().catch(() => []);
    await Promise.all(
      keys
        .filter(k => k === DATA_CACHE || k.startsWith(STORY_PREFIX) || k.startsWith(TMP_PREFIX))
        .map(k => caches.delete(k))
    );
  }
}

export function isIosSafariNotStandalone() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  return isIOS && !standalone && !readPreference('dismissInstallTip', false);
}
