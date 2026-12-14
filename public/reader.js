import {loadCatalog, loadStory, loadPreview, preferredLanguage, readPreference, writePreference, canSaveOnDevice} from './preferences.js';
import {ui} from './ui.js';
import {registerPWA, ensureAccountScope, clearOfflineData, isExplicitSignOut} from './offline.js';
import {createSceneClock} from './scene-clock.js';

const $ = id => document.getElementById(id);
const audio = $('narration');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let language = preferredLanguage();
let page = 0;
let beat = 0;
let busy = false;
let readAloud = false;
let continuous = false;
let continueTimer = 0;
const CONTINUOUS_BEAT_PAUSE_MS = 1800;
const CONTINUOUS_PAGE_PAUSE_MS = 2800;
let audioSequence = 0;
const clock = createSceneClock({ language });
clock.attachAudio(audio);
let frame = 0;
let story, entry, audioURL, scene;
const warmedClips = new Map();
let completed = false;
const params = new URLSearchParams(location.search);
const previewId = params.get('preview');
const shareToken = params.get('share');
const isShare = Boolean(shareToken && !previewId);
let activeUserId = null;
let signedOut = false;
let skipProgressSave = false;
let sessionLoggedOutAt = readPreference('loggedOutAt', 0);
if (!isShare && !previewId) registerPWA();

function saveProgress() {
  if (previewId || isShare || skipProgressSave || signedOut) return;
  writePreference('progress:' + story.id, {
    version: story.version, page, beat, language, completed, updatedAt: Date.now()
  });
  $('reader-storage-note').hidden = canSaveOnDevice();
  $('reader-storage-note').textContent = ui[language].unsaved;
}

function updateMediaSession() {
  if (!('mediaSession' in navigator) || !story) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: story.pages[page].title[language],
      artist: story.title[language],
      album: 'Papercraft Studio',
      artwork: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }]
    });
    navigator.mediaSession.playbackState = readAloud ? 'playing' : 'paused';
  } catch {}
}

function updateAudioControls(message) {
  if (!story) return;
  const text = ui[language];
  $('listen').textContent = readAloud ? text.stop : text.readToMe;
  $('listen').setAttribute('aria-pressed', String(readAloud));
  $('listen').disabled = busy;
  const contBtn = $('continuous');
  if (contBtn) {
    contBtn.textContent = continuous ? text.continuousOn : text.continuousOff;
    contBtn.setAttribute('aria-pressed', String(continuous));
    contBtn.disabled = busy;
  }
  $('voice-status').textContent = message || (readAloud ? text.reading : text.ready(story.narration.voice));
  updateMediaSession();
}

function clearContinueTimer() {
  if (continueTimer) {
    clearTimeout(continueTimer);
    continueTimer = 0;
  }
}

function clearAudio() {
  clearContinueTimer();
  audioSequence++;
  audio.onended = null;
  audio.onerror = null;
  audio.onplaying = null;
  audio.onwaiting = null;
  audio.ontimeupdate = null;
  audio.pause();
}

function passageURL(p = page, b = beat) {
  const clip = language + '-' + p + '-' + b;
  return story.audioFiles ? new URL(story.audioFiles[clip], location.origin).href : new URL(clip + '.mp3', audioURL).href;
}

function preparePassage(p = page, b = beat) {
  const url = passageURL(p, b);
  const src = warmedClips.get(url)?.src || url;
  if (audio.getAttribute('src') !== src) {
    audio.preload = 'auto';
    audio.src = src;
    audio.load();
  }
}

function warmNextPassage() {
  let p = page, b = beat + 1;
  if (b >= story.pages[p].passages[language].length) { p++; b = 0; }
  if (p >= story.pages.length) return;
  const url = passageURL(p, b);
  if (warmedClips.has(url)) return;
  const clip = {};
  warmedClips.set(url, clip);
  // Fetch the next recording while the child reads. A blob avoids another
  // authenticated media request when it is time to play, including on iOS.
  fetch(url).then(async response => {
    if (response.status === 401 && !isShare) {
      signedOut = true;
      skipProgressSave = true;
      stopReading();
      cancelAnimationFrame(frame);
      $('leaf').hidden = true;
      $('words').textContent = '';
      if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
      location.href = '/login';
      throw new Error('Authentication required');
    }
    if (!response.ok) throw new Error('Recording unavailable');
    return response.blob();
  }).then(blob => { clip.src = URL.createObjectURL(blob); })
    .catch(() => warmedClips.delete(url));
}

function stopReading() {
  readAloud = false;
  clearAudio();
  clock.setReadAloud(false);
  updateAudioControls();
}

function scheduleContinuousAdvance(request) {
  clearContinueTimer();
  if (!continuous || !readAloud || request !== audioSequence || busy) return;
  const current = story.pages[page];
  const hasNextBeat = beat < current.passages[language].length - 1;
  const hasNextPage = page < story.pages.length - 1;
  const text = ui[language];
  if (!hasNextBeat && !hasNextPage) {
    completed = true;
    saveProgress();
    readAloud = false;
    clock.setReadAloud(false);
    updateAudioControls(text.storyComplete);
    return;
  }
  const delay = hasNextBeat ? CONTINUOUS_BEAT_PAUSE_MS : CONTINUOUS_PAGE_PAUSE_MS;
  updateAudioControls(hasNextBeat ? text.pauseBeat : text.pausePage);
  continueTimer = setTimeout(() => {
    continueTimer = 0;
    if (!continuous || !readAloud || request !== audioSequence || busy) return;
    advance();
  }, delay);
}

function playPassage() {
  clearAudio();
  if (!readAloud) return;
  const request = audioSequence;
  const text = ui[language];
  clock.setReadAloud(true);
  clock.replayPassage();
  preparePassage();
  audio.currentTime = 0;
  const cutAt = continuous ? story.pages[page].promptCutSec?.[language]?.[beat] : null;
  audio.onplaying = () => {
    if (request === audioSequence) updateAudioControls();
  };
  audio.onwaiting = () => {
    if (request === audioSequence) updateAudioControls(text.loading);
  };
  audio.ontimeupdate = Number.isFinite(cutAt) && cutAt > 0 ? () => {
    if (request !== audioSequence || !continuous || !readAloud) return;
    if (audio.currentTime >= cutAt) {
      audio.ontimeupdate = null;
      audio.onended = null;
      audio.pause();
      clock.setSpeechProgress({ time: cutAt, state: 'ended' });
      scheduleContinuousAdvance(request);
    }
  } : null;
  audio.onended = () => {
    if (request !== audioSequence) return;
    if (continuous) scheduleContinuousAdvance(request);
    else updateAudioControls(text.waiting);
  };
  function failed() {
    if (request !== audioSequence) return;
    clock.setSpeechProgress({ state: 'error' });
    stopReading();
    updateAudioControls(text.failed);
    if (!isShare && !signedOut) void recheckReaderIdentity();
  }
  audio.onerror = failed;
  updateAudioControls(text.loading);
  audio.play().catch(failed);
  warmNextPassage();
}

function renderText() {
  const text = ui[language];
  const current = story.pages[page];
  document.documentElement.lang = language;
  document.title = story.title[language];
  $('book-name').textContent = story.title[language];
  $('shelf-link').textContent = previewId ? (language === 'vi' ? 'Xem bản nháp' : 'Back to review') : text.library;
  $('restart').textContent = text.restart;
  $('restart').hidden = page === 0 && beat === 0;
  $('restart').disabled = busy;
  $('english').setAttribute('aria-pressed', String(language === 'en'));
  $('vietnamese').setAttribute('aria-pressed', String(language === 'vi'));
  document.querySelector('.language-switch').setAttribute('aria-label', text.language);
  $('leaf').setAttribute('aria-label', text.storyPage);
  $('title').textContent = current.title[language];
  $('count').textContent = (page + 1) + ' / ' + story.pages.length;
  $('count').setAttribute('aria-label', text.progress(page + 1, story.pages.length));
  $('words').textContent = current.passages[language][beat];
  $('words').scrollTop = 0;
  $('art').setAttribute('aria-label', current.title[language] + '. ' + current.passages[language][beat]);
  $('back').textContent = text.back;
  $('back').hidden = page === 0 && beat === 0;
  const pending = beat < current.passages[language].length - 1;
  $('next').textContent = pending ? current.actions[language][beat] :
    page === story.pages.length - 1 ? text.finish : text.next;
  $('next').disabled = busy;
  const hotspot = $('action');
  hotspot.hidden = !pending || !current.hotspot;
  if (!hotspot.hidden) {
    const [left, top, width, height] = current.hotspot;
    Object.assign(hotspot.style, {left:left+'%', top:top+'%', width:width+'%', height:height+'%'});
    hotspot.setAttribute('aria-label', current.actions[language][beat]);
  }
  updateAudioControls();
  if (readAloud) {
    preparePassage();
    warmNextPassage();
  }
}

function setBusy(value) {
  busy = value;
  for (const id of ['next','back','action','restart']) $(id).disabled = value;
  updateAudioControls();
}

async function turn(destination, destinationBeat = 0) {
  if (busy) return;
  clearAudio();
  if (readAloud) preparePassage(destination, destinationBeat);
  setBusy(true);
  const leaf = $('leaf');
  try {
    if (!reducedMotion.matches) {
      await leaf.animate([
        {transform:'rotateY(0deg)',filter:'brightness(1)'},
        {transform:'rotateY(-84deg)',filter:'brightness(.78)'}
      ], {duration:340,easing:'ease-in',fill:'forwards'}).finished;
    }
    page = destination;
    beat = destinationBeat;
    completed = false;
    clock.goToPage(page, beat, performance.now(), { settleBeat: beat > 0 });
    renderText();
    saveProgress();
    if (!reducedMotion.matches) {
      await leaf.animate([
        {transform:'rotateY(82deg)',filter:'brightness(.8)'},
        {transform:'rotateY(-2deg)',filter:'brightness(1)',offset:.85},
        {transform:'rotateY(0deg)',filter:'brightness(1)'}
      ], {duration:650,easing:'ease-out',fill:'forwards'}).finished;
    }
  } finally {
    leaf.getAnimations().forEach(animation => animation.cancel());
    setBusy(false);
  }
  if (readAloud) playPassage();
}

function advance() {
  if (busy) return;
  const current = story.pages[page];
  if (beat < current.passages[language].length - 1) {
    clearAudio();
    beat++;
    clock.triggerReveal(beat);
    renderText();
    saveProgress();
    if (!reducedMotion.matches) $('words').animate([{opacity:.35},{opacity:1}], {duration:260});
    if (readAloud) playPassage();
    $('next').focus({preventScroll:true});
    return;
  }
  if (page === story.pages.length - 1) {
    completed = true;
    saveProgress();
    stopReading();
    if (previewId || shareToken) {
      $('next').textContent = previewId ? 'Preview complete' : ui[language].storyComplete;
      $('next').disabled = true;
      $('restart').hidden = false;
      return;
    }
    location.href = './';
    return;
  }
  turn(page + 1);
}

function setLanguage(value) {
  if (language === value) return;
  clearAudio();
  language = value;
  clock.setLanguage(language, { restartSpeech: readAloud && !busy });
  writePreference('language', language);
  renderText();
  saveProgress();
  if (readAloud && !busy) playPassage();
}

function draw(time) {
  scene.render(clock.snapshot(time));
  frame = requestAnimationFrame(draw);
}

async function recheckReaderIdentity() {
  if (isShare) return true;
  if (signedOut) return false;
  if (isExplicitSignOut(sessionLoggedOutAt)) {
    signedOut = true;
    skipProgressSave = true;
    stopReading();
    cancelAnimationFrame(frame);
    $('leaf').hidden = true;
    $('words').textContent = '';
    location.href = '/login';
    return false;
  }
  const check = await fetch('/api/me')
    .then(async r => r.status === 401 ? { expired: true, user: null } : { expired: false, user: r.ok ? await r.json().catch(() => null) : null })
    .catch(() => null);
  if (check?.expired) {
    signedOut = true;
    skipProgressSave = true;
    stopReading();
    cancelAnimationFrame(frame);
    $('leaf').hidden = true;
    $('words').textContent = '';
    if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
    location.href = '/login';
    return false;
  }
  if (check?.user?.id && (!activeUserId || check.user.id !== activeUserId)) {
    signedOut = true;
    skipProgressSave = true;
    stopReading();
    cancelAnimationFrame(frame);
    $('leaf').hidden = true;
    $('words').textContent = '';
    await ensureAccountScope(check.user.id);
    location.reload();
    return false;
  }
  $('leaf').hidden = false;
  return true;
}

window.addEventListener('storage', event => {
  if (isShare) return;
  if (event.key === 'paperbooks:loggedOutAt') {
    signedOut = true;
    skipProgressSave = true;
    stopReading();
    cancelAnimationFrame(frame);
    $('leaf').hidden = true;
    $('words').textContent = '';
    location.href = '/login';
    return;
  }
  if (event.key === 'paperbooks:owner') {
    stopReading();
    cancelAnimationFrame(frame);
    $('leaf').hidden = true;
    void recheckReaderIdentity();
  }
});

try {
  let loaded;
  if (!isShare) {
    const meState = await fetch('/api/me')
      .then(async r => r.status === 401 ? { expired: true, user: null } : { expired: false, user: r.ok ? await r.json().catch(() => null) : null })
      .catch(() => ({ expired: false, user: null }));
    if (meState.expired) {
      signedOut = true;
      skipProgressSave = true;
      if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
      location.href = '/login';
      throw new Error('Authentication required');
    }
    activeUserId = meState.user?.id || null;
    if (activeUserId && !signedOut) {
      await ensureAccountScope(activeUserId);
      sessionLoggedOutAt = readPreference('loggedOutAt', 0);
    }
    if (!signedOut && isExplicitSignOut(sessionLoggedOutAt)) {
      signedOut = true;
      skipProgressSave = true;
      location.href = '/login';
      throw new Error('Authentication required');
    }
  }
  if (previewId) {
    loaded = await loadPreview(previewId);
  } else if (shareToken) {
    loaded = await loadStory({package: '/api/shared/' + encodeURIComponent(shareToken)});
    $('shelf-link').hidden = true;
  } else {
    const requested = params.get('story');
    if (!requested) throw new Error('Story not specified');
    try {
      loaded = await loadStory({package: '/api/stories/' + encodeURIComponent(requested)});
    } catch (err) {
      if (err?.status === 401) throw err;
      const catalog = await loadCatalog();
      entry = catalog.stories.find(item => item.id === requested);
      if (!entry) throw new Error('Story not in the published catalog');
      loaded = await loadStory(entry);
    }
  }
  ({story, audioURL} = loaded);
  scene = loaded.createScene($('art'));
  if (previewId) {
    const requestedPage=Number(new URLSearchParams(location.search).get('page'));
    if(Number.isInteger(requestedPage)&&requestedPage>=1&&requestedPage<=story.pages.length)page=requestedPage-1;
    $('shelf-link').href = '/studio.html?draft=' + story.id;
    const banner=document.createElement('div'); banner.className='preview-banner'; banner.textContent='Version ' + story.versionNumber + ' · Draft preview. Only your approval adds it to the bookshelf.';
    document.body.prepend(banner);
  }
  const saved = readPreference('progress:' + story.id, null);
  if (!previewId && !isShare && saved && !saved.completed) {
    page = Number.isInteger(saved.page) ? Math.max(0, Math.min(saved.page, story.pages.length - 1)) : 0;
    beat = Number.isInteger(saved.beat) ? Math.max(0, Math.min(saved.beat, story.pages[page].passages[language].length - 1)) : 0;
  }
  clock.goToPage(page, beat, performance.now(), { settleBeat: true });
  $('english').onclick = () => setLanguage('en');
  $('vietnamese').onclick = () => setLanguage('vi');
  $('listen').onclick = () => {
    if (readAloud) stopReading();
    else {
      readAloud = true;
      playPassage();
    }
  };
  if ($('continuous')) {
    $('continuous').onclick = () => {
      continuous = !continuous;
      if (continuous) {
        if (!readAloud && !busy) {
          readAloud = true;
          playPassage();
        } else if (readAloud && audio.ended) {
          scheduleContinuousAdvance(audioSequence);
        } else {
          updateAudioControls();
        }
      } else {
        clearContinueTimer();
        updateAudioControls(readAloud && audio.ended ? ui[language].waiting : undefined);
      }
    };
  }
  $('next').onclick = advance;
  $('action').onclick = advance;
  $('back').onclick = () => {
    if (busy) return;
    completed = false;
    if (beat > 0) {
      clearAudio();
      beat--;
      clock.stepBackBeat(beat);
      renderText();
      saveProgress();
      if (readAloud) playPassage();
    } else if (page > 0) {
      turn(page - 1, story.pages[page - 1].passages[language].length - 1);
    }
  };
  $('restart').onclick = () => turn(0, 0);
  $('shelf-link').onclick = () => {
    saveProgress();
    stopReading();
  };
  window.addEventListener('pagehide', () => {
    saveProgress();
    stopReading();
    cancelAnimationFrame(frame);
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  });
  let wakeLock = null;
  const keepAwake = () => {
    if (document.visibilityState === 'visible' && navigator.wakeLock?.request) {
      navigator.wakeLock.request('screen').then(lock => {
        wakeLock = lock;
        lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
      }).catch(() => {});
    }
  };
  document.addEventListener('visibilitychange', keepAwake);
  keepAwake();
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.setActionHandler('play', () => { if (!readAloud && !$('listen').disabled) $('listen').click(); });
      navigator.mediaSession.setActionHandler('pause', () => { if (readAloud) stopReading(); });
      navigator.mediaSession.setActionHandler('previoustrack', () => { if (!$('back').hidden && !$('back').disabled) $('back').click(); });
      navigator.mediaSession.setActionHandler('nexttrack', () => { if (!$('next').disabled) advance(); });
    } catch {}
  }
  window.addEventListener('keydown', e => {
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowRight') {
      if (!$('next').disabled) { e.preventDefault(); advance(); }
    } else if (e.key === 'ArrowLeft') {
      if (!$('back').hidden && !$('back').disabled) { e.preventDefault(); $('back').click(); }
    } else if (e.key === ' ') {
      if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY' || e.target?.getAttribute?.('role') === 'button') return;
      if (!$('listen').disabled) { e.preventDefault(); $('listen').click(); }
    }
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      void recheckReaderIdentity().then(ok => {
        if (ok && !signedOut) {
          cancelAnimationFrame(frame);
          frame = requestAnimationFrame(draw);
        }
      });
    }
  });
  if (signedOut) {
    stopReading();
    cancelAnimationFrame(frame);
    $('leaf').hidden = true;
    $('words').textContent = '';
  } else {
    setBusy(false);
    renderText();
    saveProgress();
    frame = requestAnimationFrame(draw);
  }
} catch (err) {
  if (!isShare && !signedOut && err?.status === 401) {
    signedOut = true;
    skipProgressSave = true;
    stopReading();
    cancelAnimationFrame(frame);
    $('leaf').hidden = true;
    $('words').textContent = '';
    if (!isExplicitSignOut(sessionLoggedOutAt)) await clearOfflineData(true);
    location.href = '/login';
  } else if (signedOut) {
    $('leaf').hidden = true;
  } else {
    $('voice-status').textContent = ui[language].loadError;
    $('shelf-link').textContent = ui[language].library;
    $('listen').disabled = true;
    if ($('continuous')) $('continuous').disabled = true;
    $('next').disabled = true;
    $('leaf').hidden = true;
  }
}
