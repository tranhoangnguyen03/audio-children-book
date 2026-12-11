# Self-hosting verification · 2026-12-10

Implementation checked: `843f1e73c5a7dff6bfdfe2eb0e6245cf85ac835a` on `feat/independent-self-hosting`.

A new clone was fetched from GitHub into an empty directory. No node_modules, .env, database, audio cache or generated build was copied from the development checkout. Environment: Linux x64, Node 24.22.3, npm 11.21.3.

These commands completed successfully:

```sh
npm ci
npm ci --prefix runner
npm run selfhost:build
npm test
npm run test:selfhost
```

The end-to-end test started the real standalone HTTP server and Node generation worker. It created an unpublished fixture, saved a playable version and prefilled narration hashes with existing bundled MP3 bytes. A queued visual edit survived a server restart. The worker rendered its frames and completed the edit against fixed streaming provider replies. Exactly one planner response and one patch response were used; only the requested background changed. Existing audio hashes stayed ready without narration calls.

The test then reviewed and explicitly published that exact version. Local export/import and HTTP export/import preserved draft/feedback records, both saved versions, review and publication state. The restored HTTP server returned identical cached MP3 bytes and a correct partial-byte response. Corrupt audio archives and attempts to overwrite a destination were rejected. Unauthenticated page/API access and cross-origin mutation were rejected.

Existing core tests also passed dependency ordering, scoped bilingual edits, exact sayings, failed sibling recovery, worker restart reuse, structural clarification and changed-recordings-only generation.

No production Site API, production database, production recordings, model endpoint or ElevenLabs endpoint was contacted. No credentials were copied from production. No changes were merged into main or deployed to Sites.

Limits:

- Provider responses were deterministic fixtures. This run did not assess creative or narration quality. Fixture audio deliberately reuses existing bytes and does not match the fixture story.
- Browser interaction and generation using the user's real credentials were not checked on the new standalone server.
- Remote systemd installation and HTTPS proxy operation were not run. `systemd-analyze verify` reached the service command check but failed because this environment has no `/usr/bin/node`; the guide requires setting ExecStart to the installed Node 24 path. There were no service-file edits to this host.
- HTTP export was exercised against the new local server using the shared API contract, not against production Sites. Export from production remains a separate user operation.
- Imports create a separate workspace; they do not merge into an existing one. Live jobs/leases are excluded. External prototype URLs remain external.

## Local host, browser, real-provider & archive verification · 2026-12-11

Implementation checked: `feat/independent-self-hosting` starting from `e4a76bf32b667c13a93bc485d5f5eaa544a420b3`, plus the password-only standalone auth update in `selfhost/server.mjs`, `selfhost/archive.mjs`, `tests/selfhost.mjs`, `.env.example`, `README.md`, and `docs/self-hosting.md`. Environment: Linux x64, Node `v24.24.0`, npm `11.21.3`.

### 1. Deterministic tests & password-only auth

- `npm ci`, `npm ci --prefix runner`, `npm run selfhost:build`, `npm test`, and `npm run test:selfhost` all passed (`rc=0`).
- Standalone authentication was updated to password-only form login (`/login` setting an `HttpOnly`, `SameSite=Lax` cookie) plus `Authorization: Bearer <STUDIO_PASSWORD>` for API/MCP/export clients, removing the `studio` username and browser Basic auth prompt.

### 2. Browser access, playback & parent workflow (Playwright Chromium)

- Unauthenticated and bad-credential requests to `/`, `/studio.html`, `/reader.html?story=little-red`, `/api/drafts`, `/api/catalog`, `/stories/little-red/audio/en-0-0.mp3`, and `/api/worker/claim` returned `401`; `/login` showed only a password field (0 username inputs).
- Bookshelf, Studio, and Reader rendered without horizontal overflow at `1440×900` and `390×844` with zero uncaught `pageerror`s and zero app HTTP `>=400` responses (browsers emit a `404` console log for `/favicon.ico` when uncached because `public/` includes no favicon).
- Bundled Little Red reader passed EN/VI language switching, animated canvas rendering, page 2 reveal hotspot (`#action`), page turns, Back, Restart, and audio start/follow/stop (`HTTP 200 audio/mpeg`).
- Parent workflow invariants confirmed in UI and API: custom-story creation disabled (`400` on `kind:'original'`), single natural-language comment interface, `Suggest an edit` + `Approve these pages` at playable review, individual preview of multiple versions, explicit review + publication separation, and unpublished drafts excluded from the bookshelf.

### 3. Real-provider trial (disposable `/tmp/papercraft-trial-data`, `9-router` `big-brain` + ElevenLabs)

Used a disposable 4-page Little Red Riding Hood fixture (`draftId: 1b366021-093e-482e-bf64-901f9b95b441`) with exact supplied Vietnamese saying `"Đi đường thẳng, chớ la cà rừng sâu."` on page 1:

- **Storyboard (`story`, job `c6edeb23-59de-4ee7-bb7c-8a70ba0e3dcf`) & close-browser completion:** Browser closed `<1s` after queuing (`02:59:06.384Z` -> `02:59:07.181Z`, status `queued`). Worker completed runtime generation (distinct from bundled `public/stories/little-red/story.json`) with exact saying preserved verbatim on page 1 and in `signaturePhrases`. Queue wait: ~2.1s (`02:59:06.744Z` -> `02:59:08.865Z`); model execution: `43.925s` (`6,320` chars). Fresh browser reopened cleanly with zero app errors.
- **Scene direction (`scenes`, job `65b9d80b-9b94-445f-a015-e8a38f936f9f`):** Queue wait ~1.4s; model execution: `36.761s` (`5,212` chars).
- **Visual world (`style`, job `e54c7809-6cb8-49b0-b4c2-fae208075cf3`):** Round 0 `145.894s` (`12,537` chars) -> native `@napi-rs/canvas` frame rendering & visual QA (~20.8s) -> Round 1 revise `115.025s` (`12,808` chars) -> native frame rendering & visual QA (`passed` at `03:26:24.331Z`; total wall `307.1s`).
- **Playable Batch 1 (`batches`, pages 1–2, job `e2049bc0-c6ab-4c2b-82b5-e8d71f1c5da2`):** Parallel page generation `184.293s` (`page 1`: `148.710s`, `page 2`: `183.771s`; `32,939` chars) followed by ElevenLabs female EN/VI narration (`14` unique MP3s, `03:29:32.019Z` -> `03:29:58.993Z`, ~27.0s). Browser played EN & VI narration, switched audio across page/beat navigation, stopped cleanly, and reused all 14 cached MP3 files on reload (identical mtimes and `SHA-256`).
- **Scoped visual-only edit + worker restart recovery (`editJobId: 3e7eeaf0-dd05-4508-af93-045a69cbae04`):** Requested only page 1 sky colour `#f5ecd7`. Killed worker immediately after `edit_plan` saved (`state.phase === 'edit_work'`), started a replacement worker, and waited for the 90s lease to expire (`03:30:39.029Z` -> `03:32:09.614Z`). Server logs confirmed exactly one `studio.edit.plan` (saved plan reused) and one `studio.edit.page` (`17.701s`, `1` operation in `doorway-and-forest`). Note: an interrupted in-flight worker call before completion can still incur duplicate provider work if killed mid-request. Page 2 and page 1 bilingual text/exact saying stayed unchanged; all 14 narration MP3 files stayed identical (`0` ElevenLabs calls, `0ms` narration).

### 4. Real-audio export/import round-trip & remaining limits

- Reviewed and explicitly published `v2` on the disposable trial draft, then exported `/tmp/papercraft-trial-data` (`selfhost:export`) and imported into `/tmp/papercraft-trial-restored` (`selfhost:import`).
- Verified all 14 real ElevenLabs MP3 files matched byte-for-byte (`SHA-256`), both `v1` and `v2` remained accessible, and a temporary server on port `3001` with `ELEVENLABS_API_KEY=''` and `STUDIO_API_KEY=''` played cached EN/VI narration in Chromium with zero provider calls.
- **Unverified / limits:** No production Sites API, database, or recordings were accessed; parent acceptance of a real family book remains separate; `batches` page 3–4 of the 4-page trial draft, structural storyboard rewrites with real providers, systemd service installation, and public HTTPS reverse-proxy operation remain unverified.

## 1:1 Production replication verification · 2026-12-11

- **Read-only export & import:** Exported live production (`https://little-red-hidden-guest-paperbook.evergreengiant7.chatgpt.site`, Sites project `appgprj_6b15061f6cbc8191880dd80f211dfd35`) while idle (`0` active jobs) into `./backups/prod-2026-12-11` (`createdAt: 2026-12-11T04:07:40.399Z`), then imported into `./data/production-2026-12-11`. Production was never modified; `./backups/prod-2026-12-11` remains untouched outside Git (`chmod 700`).
- **Source-vs-local 1:1 diff (API + audio bytes):**
  - Catalog (`GET /api/catalog`): all `4` published books matched 1:1 (*Little Red Riding Hood* static v2, *Sói và ba chú heo con* `622733a4-4a43-46db-9b9a-c678a7b665a1`, *Cô bé Lọ Lem / Cinderella* `929997d0-7afe-41aa-962b-cfd75fd451cd`, *Tấm Cám* `9e1f0524-5d7a-4c64-a8bb-06dd294ac65f`).
  - Drafts (`8` total — `3` published, `5` unpublished WIPs) and saved versions (`40` total across all drafts): every `brief`, `signaturePhrases`, `decisions`, `runtimeRuns`, `feedback` (`12` rows), `story`, `review`, `notes`, `latest_version`, and `published_version` matched production 1:1 (`deepEqual`). All `5` WIPs remained unpublished and excluded from `/api/catalog`.
  - Cached narration: all `222` unique MP3 recordings (`32,886,529` bytes) verified byte-for-byte (`SHA-256`) against both `manifest.json` and live production `/api/audio/<hash>.mp3`.
  - External URLs: `0` external prototype/story image URLs exist in production drafts or versions (the `3` URLs in `brief.source` are plain-text literary source citations for *Cinderella* and *Tấm Cám*).
- **Local browser verification on `./data/production-2026-12-11`:**
  - Signed in via password-only `/login` form in Playwright Chromium. Bookshelf rendered all `4` published books at `1440×900` and `390×844` with zero horizontal overflow and zero app errors; Studio listed all `8` drafts and reopened all `4` inspected WIPs at their saved checkpoints; *Tấm Cám* `v1` preview opened cleanly.
  - Reader verified across *Sói và ba chú heo con*, *Cô bé Lọ Lem / Cinderella*, and *Tấm Cám*: EN/VI switching, animated paper-layer canvas frames, page 3 reveal hotspot on *Tấm Cám* (`Call Bống`), page turns, Back, Restart, and EN/VI cached audio playback (`audio/mpeg` `200`/`206`) with zero mutations to `./data/production-2026-12-11/audio/`.
- **Mutating edit, browser-close, worker-restart & WIP continuation (tested on separate clone `/tmp/papercraft-prod-clone-test` so live replica stayed untouched):**
  - Submitted a visual-only edit on `780082af-e585-4908-a886-4fb97c4ba860` (`QA · Minimal edit verification (unpublished)`) via Studio UI and immediately closed Chromium; killed the clone worker right after `edit_plan` persisted (`state.phase === 'edit_work'`), started a replacement worker, waited for 90s lease expiry, and confirmed completion (`studio.edit.plan` ran once, `studio.edit.page` `5.314s`, pages 2–3 & page 1 text untouched, all `8` cached MP3s 100% reused with `0` ElevenLabs calls, fresh browser showed `What changed` + Before/After).
  - Confirmed WIP `a7751f5c-afc2-4c4f-ae1c-3e8343a6954c` advanced cleanly from `scenes: needs_review` to `accepted`.
- **Remaining differences & device-only state:**
  - Authentication & storage differ by design (password-only `/login` cookie + Bearer + SQLite + local `audio/` vs Sites ChatGPT OAuth + D1/R2); production HTML pages served by Sites include Sites' ~1.1 KB injected wrapper while `reader.js`, `studio.js`, `paper-layers.js`, `library.js`, and `catalog.json` are byte-identical.
  - Archive exports exclude `studio_jobs` history (`0` active jobs at export time; completed `runtimeRuns` and `editResult` are preserved inside `drafts.brief`).
  - Browser-local `localStorage` preferences (`paperbooks:language`, `paperbooks:favorite:<storyId>`, `paperbooks:progress:<storyId>`, and `studio-edit-pending:<draftId>`) are device-only per browser origin and do not transfer across domains.


