// Unified scene timing clock shared by Reader, Studio preview, and R&D harnesses.
// Separates three domains:
//   1. Page clock   — page-entry unfolds, ambient/idle motion, silent-reading fallback.
//   2. Speech clock — speech-linked gestures synced to per-language audio cue timestamps.
//   3. Tap gate     — explicit reader reveals (beat changes); never triggered by clocks.

const DEFAULT_LANGUAGE = 'en';

function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function resolveCueTiming(pageObj, layer, state, beatLocalSeconds) {
  if (!layer || layer.sync !== 'speech' || !layer.cue) {
    return { drivenBy: 'page', localSeconds: beatLocalSeconds, cueAt: null, anchor: 0, waiting: false };
  }

  const cue = pageObj?.cues?.[layer.cue] || null;
  const lang = state?.language === 'vi' ? 'vi' : 'en';
  const anchor = Number.isFinite(layer.cueAnchor) ? Math.max(0, layer.cueAnchor) : 0;

  if (state?.timingMode === 'page-entry') {
    const target = Number.isFinite(cue?.pageEntryAt)
      ? cue.pageEntryAt
      : Number.isFinite(cue?.fallback)
        ? cue.fallback
        : Number.isFinite(cue?.at?.en)
          ? cue.at.en
          : 0.9;
    const start = Math.max(0, target - anchor);
    return {
      drivenBy: 'page-entry',
      localSeconds: Math.max(0, beatLocalSeconds - start),
      cueAt: target,
      anchor,
      start,
      waiting: false
    };
  }

  const baseAt = Number.isFinite(cue?.at?.[lang])
    ? cue.at[lang]
    : Number.isFinite(cue?.fallback)
      ? cue.fallback
      : Number.isFinite(cue?.at?.en)
        ? cue.at.en
        : 0.9;
  const offsetSec = (Number(state?.cueOffsetMs?.[lang]) || 0) / 1000;
  const target = Math.max(0, baseAt + offsetSec);
  const start = Math.max(0, target - anchor);

  if (state?.speechActive) {
    if (state.speechState === 'waiting') {
      return {
        drivenBy: 'speech',
        localSeconds: 0,
        cueAt: target,
        anchor,
        start,
        waiting: true
      };
    }
    const speechSeconds = Number.isFinite(state.speechTime) ? Math.max(0, state.speechTime) : 0;
    return {
      drivenBy: 'speech',
      localSeconds: Math.max(0, speechSeconds - start),
      cueAt: target,
      anchor,
      start,
      waiting: false
    };
  }

  const fallbackAt = Number.isFinite(cue?.fallback) ? cue.fallback : baseAt;
  const fallbackStart = Math.max(0, fallbackAt - anchor);
  return {
    drivenBy: 'silent-fallback',
    localSeconds: Math.max(0, beatLocalSeconds - fallbackStart),
    cueAt: fallbackAt,
    anchor,
    start: fallbackStart,
    waiting: false
  };
}

export function createSceneClock(options = {}) {
  const nowFn = typeof options.now === 'function'
    ? options.now
    : () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  let page = Number.isInteger(options.page) ? options.page : 0;
  let beat = Number.isInteger(options.beat) ? options.beat : 0;
  let language = options.language === 'vi' ? 'vi' : DEFAULT_LANGUAGE;
  let readAloud = Boolean(options.readAloud);
  let timingMode = options.timingMode === 'page-entry' ? 'page-entry' : 'speech-cued';
  let reducedMotionOverride = typeof options.reducedMotion === 'boolean' ? options.reducedMotion : null;
  let cueOffsetMs = {
    en: Number(options.cueOffsetMs?.en) || 0,
    vi: Number(options.cueOffsetMs?.vi) || 0
  };

  let enteredAt = nowFn();
  let actionAt = beat > 0 ? enteredAt - 1200 : enteredAt;
  let beatEnteredAt = { 0: enteredAt, [beat]: actionAt };

  let speechState = readAloud ? 'waiting' : 'silent';
  let speechTime = 0;
  let audioEl = null;
  let detachAudioFn = null;
  const listeners = new Set();

  function emit(reason) {
    for (const fn of listeners) fn(reason);
  }

  function syncFromAudio() {
    if (!audioEl) return;
    if (Number.isFinite(audioEl.currentTime)) {
      speechTime = Math.max(0, audioEl.currentTime);
    }
  }

  function attachAudio(element) {
    if (detachAudioFn) {
      detachAudioFn();
      detachAudioFn = null;
    }
    audioEl = element || null;
    if (!audioEl || typeof audioEl.addEventListener !== 'function') return () => {};

    const onPlaying = () => {
      readAloud = true;
      speechState = 'playing';
      syncFromAudio();
      emit('playing');
    };
    const onWaiting = () => {
      if (readAloud) {
        speechState = 'waiting';
        syncFromAudio();
        emit('waiting');
      }
    };
    const onPause = () => {
      if (speechState === 'playing' || speechState === 'waiting') {
        syncFromAudio();
        speechState = audioEl.ended ? 'ended' : 'paused';
        emit('pause');
      }
    };
    const onEnded = () => {
      syncFromAudio();
      speechState = 'ended';
      emit('ended');
    };
    const onSeeked = () => {
      syncFromAudio();
      if (audioEl.paused && speechState === 'ended' && audioEl.currentTime < (audioEl.duration || Infinity)) {
        speechState = 'paused';
      }
      emit('seeked');
    };
    const onTimeUpdate = () => {
      syncFromAudio();
    };
    const onError = () => {
      speechState = 'error';
      emit('error');
    };

    const pairs = [
      ['playing', onPlaying],
      ['waiting', onWaiting],
      ['pause', onPause],
      ['ended', onEnded],
      ['seeking', onSeeked],
      ['seeked', onSeeked],
      ['timeupdate', onTimeUpdate],
      ['error', onError]
    ];
    for (const [ev, fn] of pairs) audioEl.addEventListener(ev, fn);
    detachAudioFn = () => {
      for (const [ev, fn] of pairs) audioEl.removeEventListener(ev, fn);
      audioEl = null;
    };
    return detachAudioFn;
  }

  function goToPage(nextPage, nextBeat = 0, now = nowFn(), { settleBeat = false } = {}) {
    page = nextPage;
    beat = nextBeat;
    enteredAt = now;
    actionAt = settleBeat && beat > 0 ? now - 1200 : now;
    beatEnteredAt = { 0: enteredAt, [beat]: actionAt };
    speechTime = 0;
    speechState = readAloud ? 'waiting' : 'silent';
    emit('page');
  }

  // Explicit reader tap reveal — the ONLY way beat advances.
  function triggerReveal(nextBeat = beat + 1, now = nowFn()) {
    beat = Math.max(0, nextBeat);
    actionAt = now;
    beatEnteredAt[beat] = now;
    speechTime = 0;
    speechState = readAloud ? 'waiting' : 'silent';
    emit('reveal');
  }

  // Stepping back a beat without re-unfolding the whole page.
  function stepBackBeat(nextBeat = Math.max(0, beat - 1), now = nowFn()) {
    beat = Math.max(0, nextBeat);
    actionAt = now - 1200;
    beatEnteredAt[beat] = actionAt;
    speechTime = 0;
    speechState = readAloud ? 'waiting' : 'silent';
    emit('back');
  }

  // Mid-passage language switch: re-arms speech cues for the new language without re-unfolding the page.
  function setLanguage(nextLanguage, { restartSpeech = true, now = nowFn() } = {}) {
    const normalized = nextLanguage === 'vi' ? 'vi' : 'en';
    if (language === normalized) return;
    language = normalized;
    if (readAloud && restartSpeech) {
      speechTime = 0;
      speechState = 'waiting';
    }
    emit('language');
  }

  function setReadAloud(enabled, now = nowFn()) {
    readAloud = Boolean(enabled);
    if (readAloud) {
      speechTime = 0;
      speechState = 'waiting';
    } else {
      speechState = 'silent';
      // Give silent reading a calm beat-clock origin if audio had been stopped.
      if (!Number.isFinite(actionAt)) actionAt = now;
    }
    emit('readAloud');
  }

  function replayPassage() {
    speechTime = 0;
    if (readAloud) {
      speechState = 'waiting';
    } else {
      actionAt = nowFn();
      beatEnteredAt[beat] = actionAt;
    }
    emit('replayPassage');
  }

  function replayPage(now = nowFn()) {
    enteredAt = now;
    actionAt = now;
    beatEnteredAt = { 0: now, [beat]: now };
    speechTime = 0;
    speechState = readAloud ? 'waiting' : 'silent';
    emit('replayPage');
  }

  function setSpeechProgress({ time, state } = {}) {
    if (typeof state === 'string') {
      speechState = state;
      if (state === 'playing' || state === 'waiting' || state === 'paused' || state === 'ended') {
        readAloud = true;
      } else if (state === 'silent') {
        readAloud = false;
      }
    }
    if (Number.isFinite(time)) {
      speechTime = Math.max(0, time);
    }
    emit('speech');
  }

  function setTimingMode(mode) {
    timingMode = mode === 'page-entry' ? 'page-entry' : 'speech-cued';
    emit('timingMode');
  }

  function setReducedMotion(value) {
    reducedMotionOverride = value == null ? null : Boolean(value);
    emit('reducedMotion');
  }

  function setCueOffset(lang, ms) {
    if (lang !== 'en' && lang !== 'vi') return;
    cueOffsetMs = { ...cueOffsetMs, [lang]: Number.isFinite(ms) ? Math.round(ms) : 0 };
    emit('cueOffset');
  }

  function snapshot(now = nowFn()) {
    if (audioEl && speechState === 'playing' && Number.isFinite(audioEl.currentTime)) {
      speechTime = Math.max(0, audioEl.currentTime);
    }
    const reduced = reducedMotionOverride !== null ? reducedMotionOverride : prefersReducedMotion();
    const speechActive = readAloud && (
      speechState === 'waiting' ||
      speechState === 'playing' ||
      speechState === 'paused' ||
      speechState === 'ended'
    );
    return {
      page,
      beat,
      time: now,
      enteredAt,
      actionAt,
      pageSeconds: Math.max(0, (now - enteredAt) / 1000),
      beatSeconds: Math.max(0, (now - (beatEnteredAt[beat] ?? (beat > 0 ? actionAt : enteredAt))) / 1000),
      language,
      readAloud,
      speechState,
      speechTime,
      speechActive,
      timingMode,
      reducedMotion: reduced,
      cueOffsetMs: { ...cueOffsetMs }
    };
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function dispose() {
    if (detachAudioFn) detachAudioFn();
    listeners.clear();
  }

  return {
    attachAudio,
    goToPage,
    triggerReveal,
    stepBackBeat,
    setLanguage,
    setReadAloud,
    replayPassage,
    replayPage,
    setSpeechProgress,
    setTimingMode,
    setReducedMotion,
    setCueOffset,
    snapshot,
    onChange,
    dispose
  };
}
