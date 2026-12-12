import {loadCatalog, loadStory, preferredLanguage, readPreference, writePreference, canSaveOnDevice} from './preferences.js';
import {ui} from './ui.js';

const $ = id => document.getElementById(id);
let language = preferredLanguage();
let favoritesOnly = false;
const [catalog, me] = await Promise.all([
  loadCatalog().catch(() => null),
  fetch('/api/me').then(r => r.ok ? r.json() : null).catch(() => null)
]);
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
    } catch {}
  };
  requestAnimationFrame(() => { void paint(); });
  return canvas;
}

function render() {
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
  $('books').replaceChildren();
  for (const entry of entries) {
    const progress = readPreference('progress:' + entry.id, null);
    const favorite = readPreference('favorite:' + entry.id, false);
    const resume = progress && !progress.completed && (progress.page > 0 || progress.beat > 0);
    const href = './reader.html?story=' + encodeURIComponent(entry.id);
    const card = document.createElement('article');
    card.className = 'book-card';
    const cover = document.createElement('a');
    cover.className = 'book-cover';
    cover.href = href;
    cover.setAttribute('aria-label', text.read + ' · ' + entry.title[language]);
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
    heart.onclick = () => {
      writePreference('favorite:' + entry.id, !favorite);
      render();
    };
    meta.append(count, heart);
    const description = document.createElement('p');
    description.textContent = entry.description[language];
    const open = document.createElement('a');
    open.className = 'primary book-open';
    open.href = href;
    open.textContent = resume ? text.continuePage(Math.min(progress.page + 1, entry.pageCount)) : progress?.completed ? text.again : text.read;
    details.append(meta, description, open);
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
$('logout-btn').onclick = () => {
  fetch('/logout', { method: 'POST', headers: { Accept: 'application/json' } }).then(() => { location.href = '/login'; }).catch(() => {});
};
window.addEventListener('pageshow', render);
window.addEventListener('storage', render);
render();
