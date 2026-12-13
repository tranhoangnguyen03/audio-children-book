# R&D 03 · Audio and Performance Findings

- **Branch:** `rd/03-audio`
- **Base revision:** `554b38b` (`fix: enforce unbuilt quote scope and cancel terminal TTS error bodies`)
- **Scope:** Unified scene timing clock (`public/scene-clock.js`), controlled single-page cottage-knock blind A/B (`public/rd/03-audio/index.html`), Studio/Reader clock parity prototype, `"Make the knock gentler"` zero-clip-regeneration proof (`tests/rd-03-audio.mjs`), and isolated optional comparisons (Web Audio tactile foley; screen-off listening-only passage).
- **Paid API calls made:** `0` (zero LLM calls, zero ElevenLabs calls; all measurements use existing Little Red recordings in `public/stories/little-red/audio/`).

---

## 1. Evidence Boundaries

| Category | What is included |
| --- | --- |
| **Observed facts & deterministic tests** | MP3 frame/duration/granule measurements on `public/stories/little-red/audio/{en,vi}-3-{0,1}.mp3`; static inspection of `reader.js`, `studio-player.js`, `paper-layers.js`, `server/story.ts`, `server/edits.ts`, `server/store.ts`; Node tests (`npm test`, `node tests/rd-03-audio.mjs`); native canvas PNG renders of rest/knock/open states. |
| **Hand-authored / simulated prototypes** | Editable `paper-layers` Page 4 cottage-knock artwork (`public/rd/03-audio/cottage-knock-story.js`), procedural Web Audio tactile foley (`public/rd/03-audio/foley.js`), trimmed-clip screen-off playback + unrecorded draft spoken transition text. |
| **Pending human / parental review** | Human ear-check of EN (`900 ms`) and VI (`680 ms`) knock contact (±50–100 ms fine-tuning via preview sliders); parent blind preference between Track X and Track Y; parent judgment on whether quiet foley helps or distracts, and whether screen-off bedtime mode warrants recording alternate bridge lines. |

---

## 2. Files Added & Modified

**Added:**
- `public/scene-clock.js` — ONE unified timing clock separating **page clock**, **speech/playback clock**, and **manual tap gate**, plus pure `resolveCueTiming()`.
- `public/rd/03-audio/cottage-knock-story.js` — pure editable `paper-layers` Little Red Page 4 fixture (original + `"Make the knock gentler"` edit patch + measured clip metadata).
- `public/rd/03-audio/foley.js` — optional procedural Web Audio API paper-knock / door-rustle synthesizer (zero external audio files; strictly excluded from core A/B).
- `public/rd/03-audio/app.js` & `public/rd/03-audio/index.html` — blind Track X vs Track Y playable preview (single-soundtrack lock, phone ~390px + desktop layouts, Reader/Studio view parity, EN/VI mid-passage switch, +1.5s delay toggle, silent reading, reduced motion, cue-offset fine-tuner, collapsed key, plus separate tabs for gentler edit, optional foley, and listening-only).
- `tests/rd-03-audio.mjs` — automated verification of MP3 metadata, unified clock + `paper-layers` state transitions, zero-clip-regeneration parent edit, stale-cue re-verification, payload size, and frame-render micro-benchmark.
- `docs/rd/03-audio.md` — this report.

**Modified (strictly on `rd/03-audio` worktree):**
- `public/paper-layers.js` — wired `resolveCueTiming()`, live `reducedMotion` override, and speech-clock `settled` cache invalidation while preserving 100% legacy compatibility.
- `public/reader.js` — wired `createSceneClock` + `clock.attachAudio(audio)` across page turns, tap reveals, language switches, back/restart, and read-aloud toggles.
- `public/studio-player.js` — wired the same `createSceneClock` + `clock.attachAudio(audio)` and fixed the beat-advance page-re-unfold divergence.
- `selfhost/server.mjs` — added `'/scene-clock.js'` to `shareStaticPaths`.
- `server/story.ts` — optional backward-compatible declarative cue schema validation (`page.cues`, `layer.sync`, `layer.cue`, `layer.cueAnchor`) and `auditStoryCues(story)`.
- `server/edits.ts` — added `'sync'`, `'cue'`, `'cueAnchor'` to `timingKeys`, optional `patch.cues` under `animation` scope, and automatic `cue.verified[lang] = false` marking when `text` or `voice` edits change a cued beat.

---

## 3. Reproduction & Preview Instructions

Use Node 24 inside `/projects/audio-children-book-rd/rd-03-audio`:

```bash
export PATH="/root/.nvm/versions/node/v24.24.0/bin:$PATH"
cd /projects/audio-children-book-rd/rd-03-audio

# 1. Type-check, build server bundles, and run existing suite + R&D 03 suite
npm run check
npm run build
npm test
node tests/rd-03-audio.mjs

# 2. Launch standalone local static preview (no DB/auth/API keys required)
python3 -m http.server 4173 --directory public
# Open in browser (desktop or ~390px mobile DevTools):
# http://127.0.0.1:4173/rd/03-audio/index.html
```

---

## 4. Measured Audio Durations & Phrase Cue Timestamps

Measured directly on the existing Little Red Page 4 MP3 files (all 44.1 kHz, 128 kbps CBR MPEG-1 Layer III) using two local methods:
1. **Bitstream granule envelope extraction (13.06 ms resolution):** parsed MPEG-1 Layer III side-information `global_gain` and `part2_3_length` per 576-sample granule to locate exact speech onsets, stop closures, and inter-sentence silences.
2. **Frame-boundary audio slice verification (±26.1 ms frame step):** sliced isolated MP3 windows on exact 1152-sample frame boundaries and directly verified spoken syllable boundaries (`"The wolf"` vs `"knocked"`, `"Sói"` vs `"gõ"` vs `"cửa"`, and `"Open the cottage door"` / `"Hãy mở cửa ngôi nhà"`).

| Clip | Size | Frames | Duration | Target phrase | Verified phrase span | Recommended cue (`contact #1` / `#2`) | Tap-prompt silence cut (`prompt span`) |
| --- | ---: | ---: | ---: | --- | --- | --- | --- |
| `en-3-0.mp3` | 155,941 B | 373 | **9.744 s** | `"knocked"` | `0.784 s – 1.319 s` | **`0.90 s`** (`-kt` tap2: `1.16 s`) | `7.95 s` (`8.216 s – 9.587 s`) |
| `vi-3-0.mp3` | 130,446 B | 312 | **8.150 s** | `"gõ cửa"` | `0.575 s – 1.136 s` (`gõ` `0.575–0.771`, `cửa` `0.836–1.136`) | **`0.68 s`** (`cửa` tap2: `0.94 s`) | `6.45 s` (`6.635 s – 7.889 s`) |
| `en-3-1.mp3` | 130,446 B | 312 | **8.150 s** | Beat 2 (after tap) | `0.131 s – 8.033 s` | — | — |
| `vi-3-1.mp3` | 109,966 B | 263 | **6.870 s** | Beat 2 (after tap) | `0.144 s – 6.779 s` | — | — |

**Key measurement insight:** Vietnamese `"gõ cửa"` lands **220 ms earlier** than English `"knocked"` (`0.68 s` vs `0.90 s`), and `vi-3-0.mp3` is **1.594 s shorter** overall (`8.150 s` vs `9.744 s`). A single language-agnostic page-entry timestamp cannot align both languages even with zero buffering delay.

**Human ear-check note:** Because visual anticipation feels slightly earlier or later depending on device audio latency (~30–80 ms Bluetooth/mobile variance), human ear-check ±100 ms is still recommended; the preview page includes live EN/VI cue-offset sliders (`-250 ms` to `+250 ms`) for instant parent tuning.

---

## 5. Unified Timing Clock (`public/scene-clock.js`) & State Transitions

One module owns three strictly separated domains:
1. **Page clock (`enteredAt`, `pageSeconds`, `beatSeconds`):** Drives paper pop-up unfolds, ambient sway, and silent-reading fallback.
2. **Playback / Speech clock (`speechTime`, `speechState`):** Driven by attached `<audio>` events (`playing`, `waiting`, `pause`, `ended`, `seeking`, `seeked`, `error`). Drives ONLY layers tagged `sync: 'speech'` + `cue` + `cueAnchor`.
3. **Tap gate (`triggerReveal(nextBeat)`):** The ONLY path that advances `beat` (e.g., opening Grandma's door). Neither the page clock nor `audio.ended` ever advances a reveal.

| Scenario | Page clock | Speech clock (`speechState` / `speechTime`) | Speech-linked gesture (`wolf-paw`, `knock-tap-mark`) | Manual tap reveal (door) |
| --- | --- | --- | --- | --- |
| **Delayed audio start (+1.5 s)** | Advances normally (page unfolds & pines sway) | `waiting` / `0.00 s` | Holds calmly at rest (`-6°`) until audio plays, then lands at exact cue (`0.90 s` EN / `0.68 s` VI) | Closed until tap |
| **Pause / Resume** | Continues ambient sway | `paused` / frozen at `audio.currentTime` | Freezes cleanly at exact frame; resumes in lockstep | Closed until tap |
| **Replay passage** | Stays settled (no page re-unfold) | `waiting → playing` / resets to `0.00 s` | Re-arms and replays knock cleanly with narration | Unchanged |
| **Studio `<audio>` scrub** | Settled | Updates live via `seeked` (`settled` cache invalidated) | Scrubs forward & backward in exact lockstep | Unchanged |
| **Mid-passage EN ↔ VI switch** | Preserves `enteredAt` (no page re-unfold) | Resets to `0.00 s` for new language clip | Resolves new language cue (`0.90 s` ↔ `0.68 s`) and lands cleanly | Preserves current beat |
| **Back / Restart** | Resets beat or full page (`goToPage`) | Resets to `0.00 s` | Re-arms cleanly | Resets cleanly |
| **Silent reading (`readAloud: false`)** | Advances normally | `silent` (`speechActive: false`) | Gracefully falls back to beat clock (`cue.fallback = 0.90 s`) | Closed until tap |
| **Audio error / missing clip** | Advances normally | `error` (`speechActive: false`) | Gracefully falls back to beat clock (never stuck waiting) | Closed until tap |
| **Reduced motion** | Snaps `open = 1`, `sway = 0` | Plays audio normally | Holds calm resting pose (`-6°`), no knock shake | Snaps open immediately on tap |
| **Legacy book (no `cues`)** | Identical to `554b38b` | Ignored (`drivenBy: 'page'`) | 100% unchanged behavior | 100% unchanged |

---

## 6. Studio vs. Reader Differences Found in `554b38b` & Fixed

Inspecting `public/reader.js` and `public/studio-player.js` at `554b38b` exposed four concrete timing bugs:
1. **Studio re-unfolded Beat 0 on beat advance:** `studio-player.js` (`go(p, b)`) reset a single `started = performance.now()` and passed `{ enteredAt: started, actionAt: started }`, so clicking "Next moment" replayed the entire page-entry pop-up of persistent layers — unlike `reader.js`, which kept `enteredAt` fixed. **Fixed** by routing beat advances through `clock.triggerReveal(b)`.
2. **Studio `<audio controls>` was decoupled from animation:** Clicking Play or scrubbing the native audio bar in Studio never informed `paper-layers.js`. **Fixed** via `clock.attachAudio(audio)` + `settled` cache invalidation on `speechTime`/`speechState` changes.
3. **Reader started page-entry motion 650 ms+ before narration:** `reader.js` set `enteredAt = performance.now()` *before* the 650 ms page-turn-in animation and called `playPassage()` *after* it, guaranteeing page-entry cues fired early even before network buffering. **Fixed** for speech-linked gestures because they follow `speechTime`, not `enteredAt`.
4. **Mid-passage language switch did not re-sync gestures:** Switching EN ↔ VI restarted audio from `0` without resetting gesture timing. **Fixed** via `clock.setLanguage(lang, { restartSpeech: true })`.

---

## 7. Parent Edit Scope, Zero-Clip-Regeneration Proof & Measured Metrics

Verified via `node tests/rd-03-audio.mjs` against the real `server/story.ts`, `server/edits.ts`, and `server/store.ts` with in-memory SQLite:

- **Parent edit (`"Make the knock gentler"`):**
  - Planner scope: single page (`page: 4`), `facets: ['animation']` only.
  - Diff: 2 layers only (`wolf-paw` reduced from 28° to 14° swing; `knock-tap-mark` scale reduced from `1.05` to `0.58`).
  - **Clip regeneration:** **`0 / 16` clips regenerated (100% clip reuse)** — every SHA-256 `audioHash` in v2 is byte-for-byte identical to v1; `audioStatus(env, v2).missing.length === 0`.
  - **Isolation:** Pages 1–3 and 5–7 are deep-equal to v1; v1 row in SQLite is untouched; both EN and VI cues remain `verified`.
- **Cue re-verification when text or voice changes:**
  - Editing EN Beat 0 text on Page 4 regenerates **only 1 clip (`en-3-0`)**; `auditStoryCues()` flags **only EN as `stale`** while keeping **VI `verified`**.
  - Changing VI `narrationDelivery` (`warm → calm`) flags **only VI as `stale`** while keeping **EN `verified`**.
- **Measured overhead & performance:**
  - Page 4 JSON payload: `7,471 B` without cues → `7,741 B` with cues (**`+270 B` / `+3.61%`**, vs 120 KB per-page cap).
  - Frame render micro-benchmark (Node mock 2D context, 1,000 frames): `277.9 ms` total (**`0.278 ms/frame`** — well under a 16.6 ms 60 fps budget; real browser Canvas2D paint time still depends on GPU/mobile device).

---

## 8. Optional Separated Comparisons (Isolated from Core A/B)

Both are kept on separate tabs in `public/rd/03-audio/index.html` so they never confound Track X vs Track Y:
1. **Restrained Tactile Foley (`public/rd/03-audio/foley.js`):** Procedural Web Audio wood-paper knock (`-18 dB` default, damped triangle thump + bandpass brown noise, 0 external files) synced to the speech cue, plus a soft paper door-rustle on tap reveal. Needs parent ear-test to decide whether tactile sound adds storybook charm or distracts from the voice.
2. **Listening-Only (Screen-Off) Comparison:** Directly compares the approved Page 4 clip (which ends with `"Open the cottage door."` / `"Hãy mở cửa ngôi nhà."`) against trimming playback at the verified silence gap (`7.95 s` EN / `6.45 s` VI), pausing 650 ms, and flowing directly into Beat 2 (`en-3-1.mp3` / `vi-3-1.mp3`). Because the existing approved recordings bake screen tap instructions into Beat 0, true bedtime/screen-off listening either needs clean silence-cut metadata or a dedicated reviewed transition sentence (marked as unrecorded draft text in the preview; zero paid TTS spent).

---

## 9. Scaling Assessment: Manual Cues vs. ElevenLabs Timestamps vs. Forced Alignment

| Approach | Accuracy | Cost / Infra | Best fit |
| --- | --- | --- | --- |
| **ElevenLabs `/text-to-speech/:voiceId/with-timestamps`** | **~20–50 ms** character-level alignment returned directly with the MP3 in the **same single TTS call** | **$0 extra TTS cost**, zero extra worker binaries; returns `alignment.characters` + `character_start_times_seconds` alongside audio | **Recommended default for all newly generated books** — deterministic substring match finds `"knocked"` / `"gõ cửa"` automatically and writes `page.cues[id].at[lang]` + `clipHash[lang]` at narration time! |
| **Local forced alignment (e.g. WhisperX / Aeneas / MFA)** | ~30–80 ms | Heavy Python/model runtime on self-host box; Vietnamese accuracy varies across models | Only needed for legacy pre-recorded MP3s that were not generated via `/with-timestamps`; overkill for self-host footprint. |
| **Manual / granule-assisted cueing + fine-tuner** | ~25–50 ms after ear-check | Zero dependencies; works on legacy MP3s like Little Red today | Best **fallback & parent override** (especially for existing books and ±100 ms ear tweaks in Studio). |

---

## 10. Blind A/B Key (Review Preview Blind First!)

<details>
<summary>Expand Track X / Track Y mapping</summary>

- **Track X = Variant B (Phrase-cued playback timing via `public/scene-clock.js`):** Paw contact lands on measured audio cue timestamps (`0.90 s` EN `"knocked"`, `0.68 s` VI `"gõ cửa"`), waits during +1.5 s audio delay, freezes on pause, scrubs in lockstep in Studio, re-syncs on mid-passage EN ↔ VI switch, and falls back smoothly to the beat clock in silent reading.
- **Track Y = Variant A (Page-entry timing on page clock):** Identical art, motion curve, narration clips, and manual tap reveal, anchored at fixed `0.90 s` from page entry on the page clock — demonstrating drift under +1.5 s delay, Vietnamese timing, Studio scrubbing, pause/replay, and mid-passage language switch.

</details>

---

## 11. Recommendation

- **ADOPT (Core architecture):** Adopt `public/scene-clock.js`, the minimal `public/paper-layers.js` cue integration, the Studio/Reader clock parity fixes, and the optional backward-compatible `page.cues` / `auditStoryCues()` contract. Overhead is tiny (`+270 B` / page), legacy books stay 100% untouched, animation edits keep 100% narration clip reuse (`0` regenerated clips), and Reader/Studio playback parity resolves four real bugs in `554b38b`.
- **NEXT STEP FOR PRODUCTION SCALING:** Switch ElevenLabs narration generation in `server/store.ts` to the `/with-timestamps` endpoint (same single call, zero extra audio files) so character timestamps can be stored alongside cached narration hashes and mapped automatically to declarative `page.cues` for both EN and VI — with Studio's fine-tuner as an optional parent override.
- **PARENT DECISION REQUIRED BEFORE ADOPTING OPTIONAL EXTRAS:**
  - **Restrained tactile foley:** Keep opt-in / OFF by default until the parent hears Tab 3 and confirms it helps rather than distracts.
  - **Listening-only (screen-off) mode:** Revise/defer until the parent tests Tab 4; if wanted for bedtime, keep screen-interactive text as the primary telling and either store `promptCutSec` silence-trim offsets (zero extra TTS cost) or allow opt-in reviewed screen-off bridge lines.
