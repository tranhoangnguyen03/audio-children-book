import {loadCatalog, loadStory, preferredLanguage, readPreference, writePreference, canSaveOnDevice} from './preferences.js';
import {ui} from './ui.js';
import {registerPWA, ensureAccountScope, isStoryOffline, cacheFavoriteStory, removeOfflineStory, syncFavoriteCaches, clearOfflineData, markLoggingOut, isExplicitSignOut, isIosSafariNotStandalone, cancelAllDownloads} from './offline.js';

registerPWA();
const $ = id => document.getElementById(id);
let language = preferredLanguage();
let favoritesOnly = false;
const downloadState = new Map();
let signedOut = false;
let sessionLoggedOutAt = readPreference('loggedOutAt', 0);
let meState = { expired: false, user: null };
let me = null;
let catalog = null;
let ready = false;
window.addEventListener('storage', event => {
  if (event.key === 'paperbooks:loggedOutAt') {
    signedOut = true;
    cancelAllDownloads();
    $('books').replaceChildren();
    location.href = '/login';
    return;
  }
  if (event.key === 'paperbooks:owner') {
    cancelAllDownloads();
    $('books').replaceChildren();
    if (!ready) {
      signedOut = true;
      location.reload();
      return;
    }
    void refreshIdentityOnReturn();
    return;
  }
  if (!signedOut && ready) render();
});
meState = await fetch('/api/me')
  .then(async r => r.status === 401 ? { expired: true, user: null } : { expired: false, user: r.ok ? await r.json().catch(() => null) : null })
  .catch(() => ({ expired: false, user: null }));
if (meState.expired) {
  signedOut = true;
  if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
  location.href = '/login';
}
me = meState.user;
if (me?.id && !signedOut) {
  await ensureAccountScope(me.id);
  sessionLoggedOutAt = readPreference('loggedOutAt', 0);
}
if (!meState.expired && !signedOut) {
  try {
    catalog = await loadCatalog();
  } catch (err) {
    if (err?.status === 401) {
      signedOut = true;
      if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
      location.href = '/login';
    }
    catalog = null;
  }
}
if (!signedOut && isExplicitSignOut(sessionLoggedOutAt)) {
  signedOut = true;
  location.href = '/login';
}
ready = true;
const coverCanvases = new Map();
const sceneModules = new Map();

function loadSceneModule(url) {
  if (!sceneModules.has(url)) sceneModules.set(url, import(url));
  return sceneModules.get(url);
}

function coverCanvas(entry) {
  const key = entry.id + ':' + entry.version;
  if (coverCanvases.has(key)) return coverCanvases.get(key);
  const canvas = document.createElement('canvas');
  const half = entry.cover?.renderer === 'paper-layers';
  canvas.width = half ? 500 : 1000;
  canvas.height = half ? 425 : 850;
  canvas.setAttribute('aria-hidden', 'true');
  coverCanvases.set(key, canvas);
  const paint = async () => {
    try {
      if (entry.cover?.page) {
        const mod = await loadSceneModule(entry.cover.scene);
        if (half) canvas.getContext('2d').scale(0.5, 0.5);
        mod.createScene(canvas, {
          still: true,
          story: { renderer: entry.cover.renderer, pages: [entry.cover.page] },
        }).render({ page: 0, beat: 0, time: 3000, enteredAt: 0, actionAt: 0 });
      } else {
        const loaded = await loadStory(entry);
        loaded.createScene(canvas, { still: true }).render({ page: 0, beat: 0, time: 3000, enteredAt: 0, actionAt: 0 });
      }
    } catch (err) {
      if (err?.status === 401 && !signedOut) {
        signedOut = true;
        $('books').replaceChildren();
        if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
        location.href = '/login';
      }
    }
  };
  requestAnimationFrame(() => { void paint(); });
  return canvas;
}

function render() {
  if (signedOut) return;
  const text = ui[language];
  document.documentElement.lang = language;
  document.title = text.shelf;
  $('shelf-name').textContent = text.shelf;
  $('parent-workspace').textContent = text.parentWorkspace;
  if (me) {
    $('user-badge').textContent = me.username;
    $('user-badge').hidden = false;
    $('logout-btn').textContent = text.signOut;
    $('logout-btn').hidden = false;
  }
  $('choose').textContent = text.choose;
  $('all').textContent = text.all;
  $('favorites').textContent = text.favorites;
  $('all').setAttribute('aria-pressed', String(!favoritesOnly));
  $('favorites').setAttribute('aria-pressed', String(favoritesOnly));
  $('english').setAttribute('aria-pressed', String(language === 'en'));
  $('vietnamese').setAttribute('aria-pressed', String(language === 'vi'));
  document.querySelector('.language-switch').setAttribute('aria-label', text.language);
  document.querySelector('.shelf-filters').setAttribute('aria-label', language === 'vi' ? 'Lọc truyện' : 'Filter stories');
  const entries = (catalog?.stories || []).filter(entry => !favoritesOnly || readPreference('favorite:' + entry.id, false));
  const showOnboarding = Boolean(catalog && catalog.stories.length === 0 && !favoritesOnly);
  const onboarding = $('onboarding');
  if (showOnboarding) {
    onboarding.hidden = false;
    onboarding.replaceChildren();
    const eyebrow = document.createElement('p');
    eyebrow.className = 'muted';
    eyebrow.textContent = text.onboardingEyebrow;
    const h2 = document.createElement('h2');
    h2.textContent = text.onboardingTitle;
    const list = document.createElement('ol');
    list.className = 'onboarding-steps';
    for (const stepText of text.onboardingSteps) {
      const li = document.createElement('li');
      li.textContent = stepText;
      list.append(li);
    }
    const cta = document.createElement('a');
    cta.className = 'primary';
    cta.href = '/studio.html';
    cta.textContent = text.onboardingCta;
    onboarding.append(eyebrow, h2, list, cta);
  } else {
    onboarding.hidden = true;
  }
  $('story-count').textContent = text.count(entries.length);
  $('shelf-status').textContent = !catalog ? text.shelfError : entries.length || showOnboarding ? '' : text.empty;
  $('shelf-status').hidden = Boolean((catalog && entries.length) || showOnboarding);
  const offline = !navigator.onLine;
  const offlineBanner = $('offline-banner');
  offlineBanner.hidden = !offline;
  offlineBanner.textContent = offline ? text.offlineBanner : '';
  const installTip = $('install-tip');
  if (!offline && isIosSafariNotStandalone()) {
    installTip.hidden = false;
    installTip.replaceChildren();
    const tipText = document.createElement('span');
    tipText.textContent = text.iosInstallTip;
    const closeTip = document.createElement('button');
    closeTip.type = 'button';
    closeTip.textContent = text.dismiss;
    closeTip.onclick = () => { writePreference('dismissInstallTip', true); installTip.hidden = true; };
    installTip.append(tipText, closeTip);
  } else {
    installTip.hidden = true;
  }
  $('books').replaceChildren();
  for (const entry of entries) {
    const progress = readPreference('progress:' + entry.id, null);
    const favorite = readPreference('favorite:' + entry.id, false);
    const offlineReady = isStoryOffline(entry);
    const dl = downloadState.get(entry.id);
    const blockedOffline = offline && !offlineReady;
    const resume = progress && !progress.completed && (progress.page > 0 || progress.beat > 0);
    const href = './reader.html?story=' + encodeURIComponent(entry.id);
    const card = document.createElement('article');
    card.className = 'book-card' + (blockedOffline ? ' offline-unavailable' : '');
    const cover = document.createElement('a');
    cover.className = 'book-cover';
    cover.href = href;
    cover.setAttribute('aria-label', text.read + ' · ' + entry.title[language]);
    if (blockedOffline) {
      cover.setAttribute('aria-disabled', 'true');
      cover.onclick = e => e.preventDefault();
    }
    const title = document.createElement('h2');
    title.textContent = entry.title[language];
    cover.append(title, coverCanvas(entry));
    const details = document.createElement('div');
    details.className = 'book-details';
    const meta = document.createElement('div');
    meta.className = 'book-meta';
    const count = document.createElement('span');
    count.textContent = text.pages(entry.pageCount) + ' · ' + entry.languages.map(value => value.toUpperCase()).join(' / ');
    const heart = document.createElement('button');
    heart.className = 'favorite-button';
    heart.textContent = favorite ? '♥' : '♡';
    heart.setAttribute('aria-label', favorite ? text.removeFavorite : text.addFavorite);
    heart.setAttribute('aria-pressed', String(favorite));
    heart.onclick = async () => {
      const nextFav = !favorite;
      writePreference('favorite:' + entry.id, nextFav);
      if (nextFav) {
        downloadState.set(entry.id, { status: 'downloading', done: 0, total: 0 });
        render();
        try {
          await cacheFavoriteStory(entry, progress => {
            downloadState.set(entry.id, { status: 'downloading', ...progress });
            render();
          });
          downloadState.delete(entry.id);
        } catch {
          downloadState.set(entry.id, { status: 'error' });
        }
      } else {
        downloadState.delete(entry.id);
        await removeOfflineStory(entry.id);
      }
      render();
    };
    meta.append(count, heart);
    let badge = null;
    if (dl?.status === 'downloading') {
      badge = document.createElement('span');
      badge.className = 'offline-badge downloading';
      badge.textContent = text.downloading(dl.done, dl.total);
    } else if (dl?.status === 'error') {
      badge = document.createElement('span');
      badge.className = 'offline-badge unavailable';
      badge.textContent = text.offlineFailed;
    } else if (favorite && offlineReady) {
      badge = document.createElement('span');
      badge.className = 'offline-badge';
      badge.textContent = text.offlineReady;
    } else if (blockedOffline) {
      badge = document.createElement('span');
      badge.className = 'offline-badge unavailable';
      badge.textContent = text.offlineUnavailable;
    }
    const description = document.createElement('p');
    description.textContent = entry.description[language];
    const open = document.createElement('a');
    open.className = 'primary book-open';
    open.href = href;
    if (blockedOffline) {
      open.setAttribute('aria-disabled', 'true');
      open.onclick = e => e.preventDefault();
    }
    open.textContent = blockedOffline ? text.offlineUnavailable : resume ? text.continuePage(Math.min(progress.page + 1, entry.pageCount)) : progress?.completed ? text.again : text.read;
    details.append(meta);
    if (badge) details.append(badge);
    details.append(description, open);
    card.append(cover, details);
    $('books').append(card);
  }
  $('storage-note').textContent = canSaveOnDevice() ? text.saved : text.unsaved;
}

function changeLanguage(value) {
  language = value;
  writePreference('language', language);
  render();
}

$('english').onclick = () => changeLanguage('en');
$('vietnamese').onclick = () => changeLanguage('vi');
$('all').onclick = () => { favoritesOnly = false; render(); };
$('favorites').onclick = () => { favoritesOnly = true; render(); };
$('logout-btn').onclick = async () => {
  try {
    markLoggingOut(true);
    const res = await fetch('/logout', { method: 'POST', headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error();
    signedOut = true;
    $('books').replaceChildren();
    await clearOfflineData(false);
    location.href = '/login';
  } catch {
    markLoggingOut(false);
    $('shelf-status').textContent = ui[language].logoutFailed;
    $('shelf-status').hidden = false;
  }
};
window.addEventListener('online', render);
window.addEventListener('offline', render);
async function refreshIdentityOnReturn() {
  if (signedOut || meState.expired) return;
  if (isExplicitSignOut(sessionLoggedOutAt)) {
    signedOut = true;
    cancelAllDownloads();
    $('books').replaceChildren();
    location.href = '/login';
    return;
  }
  const check = await fetch('/api/me')
    .then(async r => r.status === 401 ? { expired: true, user: null } : { expired: false, user: r.ok ? await r.json().catch(() => null) : null })
    .catch(() => null);
  if (check?.expired) {
    signedOut = true;
    cancelAllDownloads();
    $('books').replaceChildren();
    if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
    location.href = '/login';
    return;
  }
  if (check?.user?.id && me?.id && check.user.id !== me.id) {
    signedOut = true;
    cancelAllDownloads();
    $('books').replaceChildren();
    await ensureAccountScope(check.user.id);
    location.reload();
    return;
  }
  render();
}
window.addEventListener('pageshow', event => {
  if (event.persisted) void refreshIdentityOnReturn();
  else render();
});
if (!meState.expired && !signedOut) {
  render();
  void syncFavoriteCaches(catalog, (id, state) => {
    if (signedOut) return;
    if (state.status === 'ready' || state.status === 'cancelled') downloadState.delete(id);
    else downloadState.set(id, state);
    render();
  });
}
