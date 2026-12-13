const prefix = 'paperbooks:';
const memory = new Map();
let storageAvailable = true;

export function readPreference(key, fallback) {
  try {
    const value = localStorage.getItem(prefix + key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    storageAvailable = false;
    return memory.has(key) ? memory.get(key) : fallback;
  }
}

export function writePreference(key, value) {
  memory.set(key, value);
  try {
    localStorage.setItem(prefix + key, JSON.stringify(value));
  } catch {
    storageAvailable = false;
  }
}

export function canSaveOnDevice() {
  return storageAvailable;
}

export function preferredLanguage() {
  const saved = readPreference('language', 'en');
  return saved === 'vi' ? 'vi' : 'en';
}

export async function loadCatalog() {
  const response = await fetch('/api/catalog');
  if (!response.ok) {
    const err = new Error('Could not load the bookshelf.');
    err.status = response.status;
    throw err;
  }
  const catalog = await response.json();
  catalog.stories = catalog.stories.filter(story => story.status === 'published');
  return catalog;
}

export async function loadStory(entry) {
  const packageURL = new URL(entry.package, location.href);
  const response = await fetch(packageURL);
  if (!response.ok) {
    const err = new Error('Could not load the story.');
    err.status = response.status;
    throw err;
  }
  const story = await response.json();
  const scene = await import(new URL(story.scene, packageURL).href);
  return {story, createScene: (canvas, options={}) => scene.createScene(canvas, {...options, story}), audioURL: new URL(story.audio, packageURL)};
}

export async function loadPreview(versionId) { return loadStory({package:"/api/versions/" + encodeURIComponent(versionId) + "/story"}); }
