# R&D 01 · Illustration & Art Direction (#4) + Reusable Cast/Prop Vector Assets (#3)

- **Branch:** `rd/01-illustration`
- **Base revision:** `554b38b`
- **Scope:** Little Red Riding Hood pages 2–4 (book indices `1`, `2`, `3`: *"A wolf on the path"*, *"The longer way"*, *"A knock at the door"*) via the normal editable `paper-layers` path (no custom `scene.js` code).
- **Evidence boundary (read carefully):**
  - **Observed / verified facts:** Schema validation, SQLite version immutability, zero narration-hash churn, `@napi-rs/canvas` native pixel diffs, Path2D cache reuse, payload byte counts, frame render timings, and zero-regression test runs (`npm run check`, `npm test`, `node tests/rd-01-illustration.mjs`).
  - **Simulated / hand-authored prototypes:** Both story fixtures (`baseline-story.json` and `reusable-story.json`) and their cast sheets were deterministically hand-authored via `samples/build-rd01-little-red.mjs` with zero paid LLM or ElevenLabs calls. The baseline's 5–8% per-page silhouette/colour drift models observed independent page-worker drift rather than coming from a live LLM run.
  - **Untested claims:** Live LLM reliability authoring/referencing `story.assets`, live browser visual inspection (no headless browser is installed in this environment), and parent aesthetic approval.

---

## 1. Files Added & Modified

### Core prototype changes (+126 net LOC, 100% backward-compatible)
- `public/paper-layers.js` (+21 / -2 lines): Added exported `resolveLayerPaths(layer, assets)` supporting `layer.asset`, `layer.variants`, `layer.overrides`, and optional static layer transforms `scale`, `rotate`, and `flipX` alongside existing `motion`, `sway`, and `poseGroup`.
- `server/story.ts` (+72 / -2 lines): Added declarative schema validation for optional `story.assets` (`parts` + `variants`), asset-referencing layers (`asset`, `variants`, `overrides`, `scale`, `rotate`, `flipX`), and preserved `assets` on validated story packages when present (omitted when absent).
- `server/edits.ts` (+43 / -6 lines): Allowed asset/transform fields in `applyEdit` (`scale`, `rotate`, `flipX`, `asset`, `variants`, `overrides`), added optional 4th `assets` parameter to `applyEdit` (passed automatically in `advanceEdit`), and exported `applyAssetEdit(story, patch)` for validated, immutable cast-wide asset updates (`setPart`, `removePart`, `setVariant`, `removeVariant`, `replaceAsset`).

### Prototypes, blind preview, verification & report
- `samples/build-rd01-little-red.mjs`: Deterministic generator for both editable Little Red pages 2–4 fixtures, 6-panel cast sheets, and declarative localized + cast-wide edit payloads.
- `public/rd/01-illustration/fixtures/{baseline-story.json,reusable-story.json,cast-sheets.json,edits.json}`: Generated editable fixtures preserving verbatim EN/VI text and existing `public/stories/little-red/audio/` paths.
- `public/rd/01-illustration/index.html` & `public/rd/01-illustration/preview.js`: Blind A/B browser preview (**Preview X** vs **Preview Y**) with cast sheet, pages 2–4 reveal beats, EN/VI text + real audio playback, desktop vs ~390px phone reading frame toggle, and localized + cast-wide before/after edit toggles.
- `tests/rd-01-illustration.mjs`: Automated end-to-end verification script using real `drizzle/` SQLite snapshots, real `applyEdit` / `applyAssetEdit` / `validateStory`, and native `@napi-rs/canvas` pixel diffing.
- `docs/rd/01-illustration.md`: This report.

---

## 2. How to Reproduce & Open the Blind A/B Preview

Run all commands inside `/projects/audio-children-book-rd/rd-01-illustration` with Node 24:

```bash
export PATH="/root/.nvm/versions/node/v24.24.0/bin:$PATH"

# 1. Regenerate fixtures (optional; already committed)
node samples/build-rd01-little-red.mjs

# 2. Run typecheck, full existing test suite, and R&D 01 verification
npm run check
npm test
node tests/rd-01-illustration.mjs

# 3. Serve public/ locally to inspect the blind A/B preview in a browser
python3 -m http.server 8101 --bind 127.0.0.1 --directory public
# Open: http://127.0.0.1:8101/rd/01-illustration/
```

Review workflow for a parent / reviewer:
1. Open `http://127.0.0.1:8101/rd/01-illustration/` with the bottom **Blind Key** `<details>` kept closed.
2. Compare **Preview X** and **Preview Y** across the 6-study **Cast & Style Sheet** and **Pages 2–4** (try both **Desktop** and **Phone ~390px**, test **Lift the pine** on Page 2 and **Open the door** on Page 4, and play the EN/VI narration clips).
3. Toggle **Localized edit (Page 3)** and **Cast-wide edit (Wolf · Pages 2–4)** on and off to verify edit scoping.
4. Only after forming a preference, expand **Reveal Blind Key & Measured Metrics** at the bottom (or check Section 4 below).

---

## 3. Measured Metrics

All metrics below were measured directly by `samples/build-rd01-little-red.mjs` and `tests/rd-01-illustration.mjs` (Node v24.24.0, `@napi-rs/canvas` at 1000×850).

| Metric | Baseline (standalone per-page layers) | Asset-Reusable (`story.assets`) | Delta |
| --- | ---: | ---: | ---: |
| Shared `story.assets` library JSON | 0 B | 29,681 B | +29.7 KB once |
| Page 2 JSON (`A wolf on the path`) | 24,435 B | 2,896 B | **-88.1%** |
| Page 3 JSON (`The longer way`) | 30,553 B | 2,522 B | **-91.7%** |
| Page 4 JSON (`A knock at the door`) | 26,513 B | 3,600 B | **-86.4%** |
| Mean per-page JSON | 27,167 B | 3,006 B | **-88.9%** |
| **3-page story total JSON** | **81,956 B** | **39,164 B** | **-52.2%** |
| **Extrapolated 20-page book JSON** | **543,805 B** (~531 KB) | **90,266 B** (~88 KB) | **-83.4%** (~443 KB saved) |
| Total path draws across pages 2–4 | 600 | 600 | Equal (apples-to-apples) |
| Unique `Path2D` strings compiled | 544 (9.3% reuse) | 216 (**64.0% reuse**) | **-60.3% Path2D builds** |
| Warm render time (15 frames, `@napi-rs/canvas`) | 139.04 ms/frame | 161.34 ms/frame* | Same order (~140–160 ms) |
| Localized Page-3 edit scope | 1 page edit (rewrites 38 baked paths) | 1 `set` op (`variants` + `overrides.basketRibbon`) | 0 untouched pages changed, 0 audio clips changed |
| Cast-wide Wolf edit scope (Pages 2–4) | **3 page edits / 4 standalone layer rewrites** | **1 `applyAssetEdit` (2 part ops on `assets.wolf`)** | **3× fewer page edits**, 0 audio clips changed |
| Prior saved version immutability (`v1`, `v2` in SQLite) | Preserved | Preserved (each version snapshots `story.assets`) | Verified in SQLite |

*\*Frame timing variation between 137–161 ms across runs is dominated by `@napi-rs/canvas` software shadow blur and grain compositing noise, not `resolveLayerPaths` (which executes in <0.05 ms).*

### Verified Pixel Diffs (`tests/rd-01-illustration.mjs`)
- **Localized Page-3 edit (`applyEdit`):** Page 3 changed **4,362 px**; Page 2 changed **0 px**; Page 4 changed **0 px**; `v1` in SQLite remained byte-identical; **0** narration hashes changed.
- **Cast-wide Wolf edit (`applyAssetEdit`):** Single edit to `assets.wolf` updated all 3 pages — Page 2 (**4,933 px**), Page 3 (**2,025 px**), Page 4 (**5,018 px**); `v1` and `v2` in SQLite remained byte-identical; **0** narration hashes changed.

---

## 4. Blind Variant-to-Method Key (SPOILER — read after blind preview)

> **Blind Key:**
> - **Preview X** = **Asset-Reusable (`story.assets` / Issue #3)**
> - **Preview Y** = **Baseline (Current per-page standalone layers)**

*(Deliberately assigned X = Asset-Reusable and Y = Baseline to avoid the common "first = baseline" bias.)*

---

## 5. What Worked, What Surfaced Problems, and Why

### What worked cleanly
1. **Modular `parts` + composable `variants` + per-page `overrides`:** Authoring each character around a single ground origin `(0, 0)` and a stable head anchor allowed pose variants (`rest`, `pick`, `lurk`, `trot`, `knock`, `rush`) and expression variants (`curious`, `delighted`, `wary`, `sly`, `eager`, `sweet`) to compose combinatorially without redrawing bodies or breaking face alignment.
2. **Zero-drift consistency & tiny page payloads:** Reusing 5 assets (`red`, `wolf`, `pine`, `flowerCluster`, `cottage`) cut per-page JSON from ~27 KB to ~3 KB. On a 20-page book this reduces not only storage (~531 KB → ~88 KB) but also per-page generation output tokens dramatically.
3. **Version immutability came for free:** Because `versions.story` already stores a self-contained JSON snapshot per saved version, storing `assets` inside `story` means cast-wide edits automatically preserve prior saved versions (`v1`, `v2`) without needing a separate asset-versioning table or migration.
4. **Native visual inspection caught real composition bugs:** Rendering actual PNGs via `@napi-rs/canvas` immediately exposed (a) the wolf's raised knocking paw obstructing his own snout, (b) Page 3's shortcut path terminating abruptly mid-grass, and (c) the 40-path/layer cap silently truncating flattened baseline layers until compound subpaths were combined.

### Friction / edge cases discovered
1. **Resolved path count vs per-part cap:** `validateStory` currently caps each asset part at 40 paths, but an asset with 10 parts × 10 paths could resolve to 100 paths in a single layer. Before shipping to production, add a resolved-path cap per layer (e.g., `<= 60` paths after merging `parts` + `variants` + `overrides`) so an LLM cannot bypass per-layer complexity budgets via `story.assets`.
2. **Coordinate coupling between pose variants and cast-wide edits:** A cast-wide edit to `neckScarf` and `earTuft` propagated cleanly across all 3 poses (`lurk`, `trot`, `knock`, `rush`) *only* because all pose variants kept the wolf's head and neck at the same local coordinates. If an LLM authors a pose variant that shifts the head by 40px (e.g., crouching/leaning), a shared `earTuft` or `expression` part will detach unless the pose variant also updates or matches the head coordinate anchor.
3. **Planner integration not yet wired for cast-wide natural-language edits:** `applyAssetEdit` is implemented and verified, and `advanceEdit` passes `base.story.assets` into page edits, but `plannerPrompt` and `advanceEdit` do not yet plan `assetOperations` from natural-language parent comments (left out intentionally for R&D isolation; small follow-up if adopted).

---

## 6. What Remains Untested

1. **Live LLM authoring & referencing reliability (highest risk):** We did not run live LLM calls (strict R&D boundary). It is untested whether the production model reliably:
   - Authors clean, well-anchored `story.assets` with consistent head/neck coordinates during the `style` stage;
   - Emits valid `asset`, `variants`, and `overrides` references during `batches` page generation without hallucinating nonexistent variant names or falling back to inline path redraws.
2. **Real-browser rendering & audio UX:** Verified natively with `@napi-rs/canvas` and file-existence checks, not in a live Chromium/Safari session.
3. **Parent aesthetic judgment:** Automated pixel diffs and metrics cannot judge whether a parent prefers the look, legibility, or warmth of the illustrations.

---

## 7. Recommendation: **ADOPT (with 2 targeted pre-merge refinements)**

Adopt the `story.assets` reusable cast/prop vector architecture for `paper-layers` (+126 net LOC, zero breaking changes, massive payload and edit-scope wins), gated on two focused pre-merge steps:
1. **Run a bounded live-LLM authoring trial** (style stage → 3 batch pages + 1 localized edit + 1 cast-wide edit) to confirm the model reliably generates anchored `parts`/`variants` and references them cleanly without validation thrashing. If models struggle to keep head anchors aligned across pose variants, narrow v1 to **character base + expression variants + static prop assets**, and add pose variants once prompt patterns are proven.
2. **Add production glue before merging to `main`:** (a) cap total resolved paths per asset layer in `server/story.ts` (e.g., 60 paths), (b) expose `assetOperations` in `plannerPrompt` + `advanceEdit` so cast-wide parent comments automatically plan 1 `applyAssetEdit` instead of N page tasks, and (c) update `paperFormat` / `stageFormats.style` / `stageFormats.batches` prompts in `server/runtime-prompts.ts`.

---

## 8. Handoff Outputs for R&D 02 (Animation)

R&D 02 can directly build on this branch's outputs without redrawing Little Red Riding Hood pages 2–4:
- **Reusable story fixture:** `public/rd/01-illustration/fixtures/reusable-story.json` (complete 3-page editable `paper-layers` story with 5 named cast/prop assets: `red`, `wolf`, `pine`, `flowerCluster`, `cottage`).
- **Part-level anatomy already separated:** Every character asset cleanly separates `shadow`, `tail`, `backLeg`, `body`, `chestFur`, `frontLeg`, `neckScarf`, `head`, `ears`, `earTuft`, `muzzle`, `expression`, `arms`, `nightcap` (wolf) and `shadow`, `legs`, `cloak`, `cloakTrim`, `hoodBack`, `head`, `hoodTrim`, `expression`, `arms`, `basket`, `basketRibbon` (red) — directly enabling R&D 02 to test per-part animation, hinge pivots, secondary motion, or timed expression/pose handoffs on the exact same art!
- **Renderer extensions ready:** `resolveLayerPaths`, `scale`, `rotate`, and `flipX` are already integrated in `public/paper-layers.js` alongside `poseGroup`, `fromBeat`/`toBeat`, `fromTime`/`toTime`, `sway`, and `motion` keyframes.
