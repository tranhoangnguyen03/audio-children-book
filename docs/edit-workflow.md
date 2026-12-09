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
