# Planned story edits

One parent comment enters a durable job. The viewed page provides context, not a scope restriction. The runtime model plans the smallest sufficient change across existing pages and assigns text, visual, animation and narration-delivery work. The UI does not ask the parent to choose single-page versus composite editing.

## Execution

1. Save the comment and job together. Repeated submission of the same request ID returns that job. A different concurrent comment is rejected explicitly.
2. Plan against an exact saved version. A meaningful unresolved choice produces one durable question and no edits. Clear requests execute without another approval gate.
3. Execute at most two independent page tasks concurrently. Tasks that depend on changed pages wait for their outputs. The existing service worker renders only pages needed for visual tasks via its `needsFrames` protocol.
4. Apply layer operations and allowed text/delivery changes. Code rejects changes outside the task scope. Preserve locked source sayings and untouched pages, layers and recordings. Save successful task outputs even when a sibling fails. Before a text edit creates page overrides on a legacy book, copy its complete existing script into the override map; later edits and review must retain every page.
5. Commit one combined version, updated script/scene records and affected review state together. A deterministic version ID makes recovery after a lost commit response reuse the saved result.
6. Generate only audio hashes newly introduced by the edit. Show affected pages and Before/After playback. Parent chooses Suggest an edit or Approve. Publishing remains separate.

Planning, saved task outputs, dependencies, retries and clarification questions live in the Site database. The browser is not required after submission. Existing workers need no upgrade. No model critique gate is added to page review.

## Current limits

The planner supports generated paper-layer pages. It preserves page and passage counts. Structural rewrites and edits to unbuilt pages require clarification and the existing storyboard flow. Narration edits support warm, calm and cheerful delivery per language with the configured female narrator; selecting another speaker needs separate voice configuration. Do not claim a requested speaker was changed when only delivery was changed.

## Review batches

`batchPlan` retains existing review boundaries and fits remaining pages into at most five initial synthesis rounds, with a minimum of two pages per round. Worker concurrency (two page requests) is separate from review batch size. The UI lists planned ranges. Edit scope is independent of both.

## Other LLM flows

Apply the same plan/work/assemble/review pattern when extending initial story drafting, visual development or narration production. Preserve each existing parent checkpoint; do not introduce planning calls for simple approval, replay or publication. These other generation paths have not been migrated in this change.

## Evidence

Run `node tests/workflow.mjs` and `node tests/batches.mjs`. The former covers production API paths with deterministic providers, native worker rendering, submission idempotency, planner restart, page scope, patch application, composite dependencies, retry reuse, changed-audio-only generation and clarification. It spends no external API credits.

Events: `studio.job.queued`, `studio.edit.plan`, `studio.edit.page`, `studio.client.error`. Client reports cover submission/watch failures; they cannot guarantee delivery during a complete network outage. A pending request ID is also retained in browser local storage for submission recovery.

## Storyboard revisions (stage 1)

With background mode enabled, a comment in Story & script on an existing script now enters a saved plan, bounded text/scene tasks and one atomic storyboard update. The plan sees all script pages, including unbuilt pages, the current source/adaptations, exact sayings and parent feedback. One task per affected page may update bilingual text, separate scene direction, or both; dependencies carry revised output forward. Two independent tasks can run together. Completed outputs survive retries and restart.

Page insertion, removal, reordering or changed passage counts use one complete-story rewrite task. Locked sayings retain their exact text and metadata; only their assigned page may move. A quote conflict or unresolved source choice asks a saved question without changing the storyboard. An already satisfied request finishes without changes. Answers to saved questions retain the original request.

The parent reviews changed story/scene checkpoints. Existing visual approval remains unless the plan identifies a cast/asset/style change. Playable batches become outdated but all saved playable versions, recordings and publication choices remain untouched. Preparing revised artwork is still the existing generation path; this stage does not migrate visual planning or synthesis. Initial story creation still uses one complete runtime proposal call, with no extra planning call. No source-retrieval capability is claimed.

The existing comment UI shows the plan during work, a saved question or retry action on return, and the combined storyboard change summary. No extra approval form or model critique loop was added. The new job state stores successful planning/task durations; these are not a full queue/render/audio timing breakdown.

### Stage 1 live acceptance evidence · 2026-12-10

Deployed Site v34, source `75a32491d929bb35dff049d7cce127c0d17c803c`, deployment `appgdep_6b1a38a837a481919cb3281197ef3606`.

An unpublished six-page regression fixture reused historical Pigs scripts. Real provider job `855794b1-83e7-479e-8401-c6a33e082ce9` on draft `e239a4b4-b0e6-437c-b48e-0d395afab128` corrected the wolf eating the pigs into both escape-and-shelter beats. The planner selected pages 3 and 4, with page 4 dependent on page 3. Reading both languages and scene directions confirmed the requested actions and continuity into the unchanged brick-house and ending pages. Pages 1, 2, 5 and 6 stayed byte-identical; the exact Vietnamese saying stayed unchanged. No playable version, narration or publication was created. The always-on worker completed it without a browser driving the job.

Submission-to-completion: 52.864 seconds. Planning: 13.095 seconds; page 3 worker: 11.652 seconds; dependent page 4 worker: 16.714 seconds. The remaining 11.403 seconds includes queue/dispatch/persistence; those parts cannot be separated from this trace. Rendering and narration were not requested. This is one live text/scene continuity check, not a general latency or creative-quality guarantee.

Deterministic outcome tests cover unillustrated pages, bounded scope, dependency ordering, saved sibling reuse after failure/restart, one combined commit, locked-saying clarification, clarification context, structural reorder and quote remapping. Structural rewrites were not tested with the real provider. Local browser checks reached the studio start screen with custom creation disabled; the new revision-result UI was not exercised in the browser. Parent acceptance remains pending. Initial story generation still uses its existing single whole-proposal call; visual planning, synthesis and narration flows have not been migrated.
