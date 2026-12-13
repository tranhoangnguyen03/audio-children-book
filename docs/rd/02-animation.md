# R&D 02 · Animation and Rendering Findings

- **Branch:** `rd/02-animation`
- **Base revision:** `554b38b` (`fix: enforce unbuilt quote scope and cancel terminal TTS error bodies`)
- **Recommendation:** **Adopt** the targeted declarative extension to `public/paper-layers.js` (`parent` joint chains, per-keyframe `ease`, non-uniform `scaleX`/`scaleY`/`skewX`/`skewY` hinge projection, continuous `poseGroup` handoffs, and dynamic reduced-motion support) together with the `public/studio-player.js` timing-parity fix. **Do not** adopt Three.js, Blender, or a heavy 2.5D skeletal runtime.

---

## 1. Evidence Boundaries

To avoid conflating automated checks with parental taste:

- **Observed deterministic facts (verified by `tests/rd-02-animation.mjs` & `npm test`):**
  - Schema validation (`server/story.ts`) and localized edit execution (`server/edits.ts` `applyEdit`) pass for both fixtures and reject invalid parent references, parent cycles, invalid easing names, and out-of-range skew angles.
  - Exact 2D affine matrix tracking confirms **0.000 px joint drift** (`< 1e-6 px`) across shoulder, elbow, neck, and door-latch chains through every sampled frame (`0.2s–4.5s` on Beat 0 and `0.0s–0.85s` on Beat 1), while preserving array paint order for occlusion.
  - Visual inspection of `@napi-rs/canvas` rendered PNG frames verified paw-to-door contact (`x >= 554px` at `t = 2.12s` and `2.92s`), clear anticipation wind-up (`x < 535px` at `t = 1.90s`), hinged door foreshortening (`width < 25px` at open), and Page 2 pine lift-the-flap reveal.
  - Applying `"Make the knock gentler. Keep everything else."` through real `applyEdit` mutates only `motion` on 7 Page 4 layers, leaves pages 1–3 and prior editions byte-identical, and produces **0 new speech clips** (identical SHA-256 narration hashes).
  - Existing `tests/batches.mjs`, `tests/paper-layers.mjs`, and `tests/workflow.mjs` all remain green.
- **Hand-authored prototype scope:**
  - The Little Red Riding Hood Page 4 and Page 2 `paper-layers` scenes in `public/rd/02-animation/fixtures.js` are hand-authored declarative JSON fixtures (zero paid LLM or ElevenLabs calls). Prompt updates were added to `server/runtime-prompts.ts` and `server/edits.ts`, but live LLM authoring quality using `parent`/`ease`/`skewY` has **not** been tested against a real model provider yet.
- **Untested / awaiting parent review:**
  - Live blind A/B parental preference between **Performance X** and **Performance Y** on desktop and physical phone screens.
  - Real GPU frame rates on low-end mobile Safari/Chrome (only Node JS transform overhead and CPU software Skia `@napi-rs/canvas` frame timings were measured here).

---

## 2. Files Added and Modified

### Modified runtime & schema files
- `public/paper-layers.js` — Minimal declarative extensions: `parent` transform chains (preserving array paint order and inheriting visibility/alpha/same-beat pop-up), per-keyframe `ease` (`smooth`, `linear`, `in`, `out`, `inOut`, `back`, `spring`), `scaleX`/`scaleY`/`skewX`/`skewY` motion channels, continuous `poseGroup` handoffs (eliminating flat 1.5%-height pancake-squash resets on beat/time pose swaps), and live `reduced` / `reducedMotion` support.
- `public/studio-player.js` — Fixed Studio vs. Reader parity bug: preserves `enteredAt` across beat advances on the same page and updates only `actionAt`, matching `public/reader.js`.
- `server/story.ts` — Validates optional `layer.parent` (format, target existence, no self-parent, no cycle) and motion keyframe `scaleX`, `scaleY`, `skewX`, `skewY`, and `ease`.
- `server/edits.ts` — Allows `parent` in `placementKeys`, exposes `parent` in edit planner layer summaries, and documents the new motion fields in `editPromptFor`.
- `server/runtime-prompts.ts` — Documents `parent`, `ease`, and `scaleX`/`scaleY`/`skewX`/`skewY` concisely in `paperFormat`.

### Added R&D prototype, preview, tests, and docs
- `public/rd/02-animation/paper-layers-baseline.js` — Verbatim unmodified copy of `554b38b:public/paper-layers.js` used exclusively by the blind A/B preview page to compare today’s baseline directly against the improved renderer.
- `public/rd/02-animation/fixtures.js` — Editable 4-page Little Red Riding Hood `paper-layers` fixtures (Baseline Page 4, Improved Page 4, Transfer Page 2 pine reveal, and the exact `GENTLER_KNOCK_TASK` / `GENTLER_KNOCK_PATCH` for `applyEdit`).
- `public/rd/02-animation/index.html` & `public/rd/02-animation/app.js` — Blind A/B moving preview page (unlabeled Performance X vs. Performance Y, Desktop & Phone 390px viewport toggle, EN/VI audio reuse, one soundtrack at a time, Reader vs. Studio mode toggle, Reduced Motion toggle, Before/After "Gentler knock" toggle, Transfer Scene preview, and collapsed method key).
- `tests/rd-02-animation.mjs` — Automated verification suite covering validation, backwards compatibility, joint cohesion, occlusion, contact, child-led waiting, tap reveal, Back/Replay, reduced motion, real `applyEdit` localization & 0 new audio clips, Studio/Reader parity, Page 2 transfer, and frame/payload metrics.
- `docs/rd/02-animation.md` — This findings report.

---

## 3. Reproduction and Local Preview Instructions

### Automated verification (Node 24, zero paid APIs)
```bash
export PATH="/root/.nvm/versions/node/v24.24.0/bin:$PATH"
cd /projects/audio-children-book-rd/rd-02-animation
npm run check
npm run build
npm test
node tests/rd-02-animation.mjs
```

### Live blind A/B moving preview (Desktop & Phone ~390px)
Serve `public/` locally (read-only static server, no production DB or live repo touched):
```bash
cd /projects/audio-children-book-rd/rd-02-animation/public
python3 -m http.server 4173 --bind 127.0.0.1
```
Then open:
- `http://127.0.0.1:4173/rd/02-animation/index.html`

Review **Performance X** and **Performance Y** side-by-side (use **Sync replay X & Y**, **Read to me**, **Phone (390px)**, **Reduced motion**, **Studio mode**, and tap the cottage door hotspot or **Sync open door**) **before** expanding the collapsed Method Key at the bottom of the page or Section 9 below.

---

## 4. Observed Motion Quality & Defects Solved

### What today’s unmodified `paper-layers.js` can and cannot do
1. **Flat world-space layers prevent coordinated weight transfer.** Without `parent`, rotating a character’s torso to lean into a knock immediately detaches unparented limb layers at the shoulder/neck. Authors must either keep the torso rigid (as in our baseline) or swap static full-body `poseGroup` frames like a choppy slideshow.
2. **Smoothstep-only interpolation kills impact weight.** Hardcoded Hermite smoothstep (`t²(3 - 2t)`) decelerates every keyframe to zero velocity *before* arrival. The paw floats softly into the door instead of striking it, and the door oozes sideways instead of jolting and ringing back.
3. **Uniform `scale` prevents cut-paper hinges.** Opening a cottage door or folding back a tall pine requires horizontal foreshortening (`scaleX`) and slight perspective tilt (`skewY`) around the hinge edge; uniform `scale` forces a flat pose swap.
4. **Hidden `poseGroup` pancake-squash artifact (discovered during prototype testing).** In base `554b38b`, line 65 computed `open` per individual layer rather than per `poseGroup`. Whenever a Beat-1 pose replaced a Beat-0 pose in the same `poseGroup`, the incoming pose squashed vertically to `1.5%` height and popped back up over 850 ms — jarring on a door or character already standing upright. Continuous `poseGroup` handoff (`open = 1` when an earlier slot exists in the same `poseGroup`) eliminates this cleanly without breaking initial Beat-0 page pop-ups.

### What the targeted extension achieves
- **Attached joints with clean occlusion:** `wolf-tail → wolf-body`, `wolf-far-ear → wolf-head → wolf-body`, `wolf-forearm-paw → wolf-upper-arm → wolf-body`, and `door-latch → door-panel` stay mathematically locked (`0.000 px` drift) while array order still paints tail behind torso, far ear behind head, and knocking arm in front of torso.
- **Readable cause-and-effect:** Anticipation wind-up (`ease: 'back'`), accelerating strike (`ease: 'in'`), sharp door jolt (`ease: 'out'`) + damped wood shudder & latch rattle (`ease: 'spring'`), and two brief paper dust puffs communicate the knock visibly even with sound muted.
- **Quiet child-led pacing:** After `t = 4.2s`, all limbs and the door settle completely still; the door stays shut indefinitely (`t = 10s, 30s`) waiting for the child’s tap on the door hotspot or button.
- **Hinged reveal & calm reduced motion:** Tapping "Open the door" swings the existing door panel smoothly on its right jamb (`scaleX: 1 → 0.16, skewY: 0 → 11°`) with the latch riding attached, revealing Grandma’s quilt/nightcap inside. Reduced motion snaps immediately to calm, settled poses with zero frozen mid-action dust puffs.

---

## 5. Measured Metrics

| Metric | Unmodified Baseline | Targeted Improvement | Delta / Notes |
| --- | ---: | ---: | --- |
| Page 4 JSON payload | 13,399 B | 18,157 B | +4,758 B (+35.5%; 15.1% of 120 KB/page cap) |
| Page 4 layer count | 18 layers | 31 layers | +13 layers (7 articulated Beat-0 + 7 Beat-1 limbs/latch; well under 100/page cap) |
| `public/paper-layers.js` size | 5,554 B | 8,218 B | +2,664 B (+48%; zero external deps) |
| Joint drift (shoulder / elbow / neck / latch) | N/A (rigid torso required to avoid drift) | `0.000 px` (`< 1e-6 px`) | Measured across 37 frames (`200–4500 ms`) + Beat 1 swing |
| JS-only transform/dispatch cost (Node 24) | 0.053 ms/frame | 0.121 ms/frame | +0.068 ms/frame (< 1% of 16.67 ms 60fps budget) |
| CPU software Skia (`@napi-rs/canvas`, 1000×850) | 130.23 ms avg (150.26 p95) | 149.77 ms avg (220.64 p95) | +15.0% in software worker; dominated by per-path `shadowBlur = 6` |
| Page 2 transfer scene (`@napi-rs/canvas`) | — | 106.03 ms avg (125.94 p95) | 13 layers, 0 px joint drift |
| Localized edit ("Gentler knock") patch size | — | 2,897 B (7 `set` ops) | `motion` only on Page 4; 0 path edits; 0 text edits; 0 other pages |
| New speech clips after "Gentler knock" | — | **0 clips** | 100% SHA-256 audio hash reuse across all 4 pages (EN + VI) |

---

## 6. Studio vs. Reader Parity Finding

Inspecting `public/studio-player.js` alongside `public/reader.js` uncovered a real animation parity defect in base `554b38b`:
- **`reader.js`** sets `enteredAt` when entering a page and preserves `enteredAt` when advancing a reveal beat (`beat++`), updating only `actionAt`.
- **`studio-player.js`** previously stored a single `started` timestamp and passed `{ enteredAt: started, actionAt: started }` on every `go(page, beat)` call. Clicking **Next moment** in Studio therefore reset `enteredAt`, causing Beat-0 scenery and Beat-0 timed layers to re-pop from flat and replay from `t = 0` during Beat 1 — visibly diverging from the child’s Reader.

**Fix applied & verified:** `public/studio-player.js` now tracks `enteredAt` (reset only on page change or explicit Replay) separately from `actionAt` (updated on beat transitions). `tests/rd-02-animation.mjs` verifies byte-identical rendered draw sequences and transform matrices between Studio and Reader across Beat 0 → Beat 1.

**Remaining intentional UI difference:** Reader exposes the direct canvas tap hotspot (`#action` from `page.hotspot`) for children, whereas Studio Player advances beats via the **Next moment** toolbar button. Adding an optional clickable hotspot overlay to Studio Player is straightforward if desired for parent QA.

---

## 7. Transfer to Scene 2 (Built) & Scene 3 (Analysis)

### Scene 2 — Page 2 (“A wolf on the path”, pine reveal) — Built & verified
Using the **exact same 3 declarative primitives** (`parent`, `ease`, `scaleX`/`skewY`) with zero story-specific JavaScript:
- **Beat 0:** Wolf hides behind the tall foreground pine (`p2-wolf-body` painted earlier in array order) and peeks slightly (`p2-wolf-head` parented to `p2-wolf-body`, `ease: 'back'`), while the pine rustles softly (`ease: 'out' → 'spring'`). Little Red’s hood/head and swinging basket stay attached to `p2-red-body`.
- **Beat 1 (child taps "Lift the pine"):** The tall pine folds smoothly aside around its right base (`pivotX: 792, pivotY: 706`, `scaleX: 1 → 0.24, skewY: 0 → -9°, rotate: 0 → 14°, x: 0 → 118, ease: 'back'`), revealing the wolf stepping out onto the path with head and gesturing arm locked (`0.000 px` drift).

### Scene 3 — Page 3 (“The longer way”, flowers & wolf shortcut) — What is needed
Page 3 has two simultaneous narrative beats in one frame: Red stepping off the path to bend down and pick a flower, while the wolf runs along the far woodland ridge taking the shortcut toward the cottage.
- **Already supported by this exact schema (no further renderer features needed):**
  1. **Red bending & picking:** `red-waist` (root) → `red-torso` → `red-head` + `red-arm` (`parent` chains keep hood, arm, and basket attached during the bend).
  2. **Flower pickup handoff:** Draw the ground flower with `toTime: 2.2` and a matching picked flower layer with `parent: 'red-arm'` and `fromTime: 2.2` (same `poseGroup: 'picked-flower'` so there is zero double-render or fade dip at handoff — no dynamic reparenting runtime needed).
  3. **Wolf shortcut into the distance:** Put the running wolf layers *between* the far hill and midground hill layers (array order handles natural hill occlusion), move along the ridge with `x`/`y` + uniform `scale: 0.9 → 0.42` (`ease: 'inOut'`), and articulate his bounding legs/tail/head with `parent` chains.
- **Nice-to-have later (not blocking):** A lightweight optional `loop` flag for repetitive bounding strides or subtle flower bobbing if multi-second run cycles exceed 16 keyframes; for 0–6s storybook actions, 16 keyframes already covers 4–5 full strides cleanly.

---

## 8. Shared Timing Contract for R&D 03 (Audio & SFX Cues)

R&D 03 does **not** need custom scene JS hooks to synchronize non-speech sound effects with motion. Every visible action in `paper-layers` already runs on deterministic beat-local timestamps (`localSeconds` from `enteredAt` on Beat 0, or `actionAt` on Beat 1+):

| Scene & Beat | Visual Event | Exact Local Timestamp | Suggested SFX Cue | Edit Coupling |
| --- | --- | --- | --- | --- |
| Page 4, Beat 0 | Wolf approach steps | `0.52s`, `1.04s`, `1.55s` | Soft gravel/leaf footfalls | Unchanged on knock edit |
| Page 4, Beat 0 | Knock 1 paw contact + door jolt | `2.12s` (gentler: `2.18s`) | Hollow wood knock + subtle latch clink | Lower gain / softer variant when knock is made gentler |
| Page 4, Beat 0 | Knock 2 paw contact + door jolt | `2.92s` (gentler: `3.00s`) | Hollow wood knock + subtle latch clink | Lower gain / softer variant when knock is made gentler |
| Page 4, Beat 1 | Child taps "Open the door" | `actionAt + 0.00s..0.72s` | Latch lift (`0.0s`) + wooden hinge creak (`0.08s..0.65s`) | Triggered solely on child tap; cancelled on Back/Replay |
| Page 2, Beat 0 | Something stirs behind pine | `1.15s` | Soft pine needle rustle | Quiet ambient hint |
| Page 2, Beat 1 | Child taps "Lift the pine" | `actionAt + 0.00s..0.82s` | Paper/branch brush whoosh | Triggered solely on child tap |

If R&D 03 adds an optional declarative `page.cues = [{ beat, t, cue, gain }]` array validated alongside `art.layers`, both animation and SFX can be edited atomically in one `applyEdit` call without touching narration speech hashes.

---

## 9. Recommendation

**Adopt** this targeted declarative extension to `public/paper-layers.js` (and the `public/studio-player.js` timing-parity fix):
- **High motion gain, minimal complexity:** +2.6 KB of zero-dependency 2D Canvas code solves the four core storytelling motion failures (joint detachment, floaty smoothstep contact, missing paper hinges, and `poseGroup` pancake-squash) while staying 100% declarative, JSON-editable via `applyEdit`, and backwards-compatible with every existing book and test.
- **No 2.5D/3D engine migration warranted:** Three.js, Spine, or Blender would break the single-JSON declarative edit model, inflate bundle/authoring complexity, complicate offline worker frame capture (`@napi-rs/canvas`), and add zero visual advantage for flat cut-paper picture books.
- **Recommended next step before production merge:** Run one real-provider Studio edit/generation trial with `paperFormat` to verify LLM reliability authoring `parent` chains and `ease` keyframes, and collect parent blind A/B feedback on desktop + phone via `public/rd/02-animation/index.html`.

---

## 10. Blind A/B Method Key (Spoiler — Review Preview First)

- **Performance X:** **Targeted Declarative Improvement** (`public/paper-layers.js` + `createImprovedStory()` — `parent` joint chains, `ease` curves, `scaleX`/`scaleY`/`skewY` door hinge & recoil, continuous `poseGroup` handoff).
- **Performance Y:** **Unmodified Baseline** (`public/rd/02-animation/paper-layers-baseline.js` verbatim from `554b38b` + `createBaselineStory()` — flat unparented layers, smoothstep-only keyframes, uniform `scale`, static open-door swap).
