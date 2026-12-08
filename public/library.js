import {loadCatalog, loadStory, preferredLanguage, readPreference, writePreference, canSaveOnDevice} from './preferences.js';
import {ui} from './ui.js';

const $ = id => document.getElementById(id);
let language = preferredLanguage();
let favoritesOnly = false;
const catalog = await loadCatalog().catch(() => null);
const loadedStories = new Map();
if (catalog) {
  await Promise.all(catalog.stories.map(async entry => {
    try { loadedStories.set(entry.id, await loadStory(entry)); } catch {}
  }));
}

function render() {
  const text = ui[language];
  document.documentElement.lang = language;
  document.title = text.shelf;
  $('shelf-name').textContent = text.shelf;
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
  $('story-count').textContent = text.count(entries.length);
  $('shelf-status').textContent = !catalog ? text.shelfError : entries.length ? '' : text.empty;
  $('shelf-status').hidden = Boolean(catalog && entries.length);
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
    cover.append(title);
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 850;
    canvas.setAttribute('aria-hidden', 'true');
    cover.append(canvas);
    const loaded = loadedStories.get(entry.id);
    if (loaded) loaded.createScene(canvas, {still:true}).render({page:0,beat:0,time:3000,enteredAt:0,actionAt:0});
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
window.addEventListener('pageshow', render);
window.addEventListener('storage', render);
render();
