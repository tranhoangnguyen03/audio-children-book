# Runtime story production

The established-story route requires only a title and optional parent preferences. Custom-story entry is disabled. No title-specific story packages or branching templates ship with the application.

The server calls an OpenAI-compatible streaming Chat Completions endpoint. Configure STUDIO_API_BASE, STUDIO_MODEL and secret STUDIO_API_KEY in Sites environment settings. The key never reaches browser code. Requests carry the saved brief, current checkpoint, prior decisions and parent feedback.

1. Generate a complete bilingual script and a proposed source telling. The parent approves or requests changes.
2. Generate every scene action plan from the accepted script; the parent reviews the complete proposal.
3. Generate original paper-layer cast, asset and motion studies from the accepted storyboard. Rendered frames are submitted for model visual review. Failed reviews trigger up to two focused revision attempts, with the actual rendered frames and critique sent back to the model. Approval stays disabled until the illustration check passes.
4. Generate the two playable pages concurrently from the same approved script and visual prototypes. The parent chooses Suggest an edit or Approve these pages; there is no model review or repair loop for page pairs. Generate only missing narration, two unique clips at a time, using the existing audio cache.
5. The parent reviews playback and audio and chooses an exact saved version for the bookshelf. Runtime generation never approves or publishes.

Generation runs while the browser request remains open and streams status. Keep the tab open. Failed model calls preserve earlier saved work. A brief revision check prevents overwriting concurrent work. After a lost connection, refresh to inspect saved state before retrying.

Limits: this model connection has no runtime web search. Source descriptions are explicitly model-proposed, not verified citations. Image-based QA samples rendered states and does not prove continuous animation or spoken narration. The parent playback/listening review remains required. API provider failures are surfaced without replacing saved work with canned content.

Upstream edits mark later checkpoint work out of date. Rebuilding from a changed storyboard starts at the first batch; older saved versions remain available. Each completed page is saved separately with serialized database writes. If one page request fails, the other can finish and save. Resume generates only unfinished pages; the final version always retains story order. Narration also saves successful clips if a sibling request fails.

For an existing playable batch, frame-guided revisions return artwork only for the pages that need changes. The server keeps narration, titles, reveal labels and untouched pages exactly as saved; the revised pair goes straight back to the parent for review.

Performance: page generation uses at most two concurrent model requests within the current pair; it never starts later pairs before parent approval. Narration uses at most two concurrent requests per action and deduplicates identical passage hashes. Source sayings and shared visual prototypes remain in the context; a duplicate legacy script is omitted when an accepted script exists. Run history records each page’s elapsed time and received output size. Concurrency shortens serial waiting when the provider supports overlapping requests; provider queueing can still limit speed.

## Background mode

A persistent D1 job queue and a separately hosted Node worker are available behind `STUDIO_BACKGROUND_JOBS=true`. Until that flag and the worker secret are configured, the browser-driven flow above remains active. See `runner/README.md` for installation, exact recovery behavior and live acceptance checks. Do not describe a deployment as durable until the worker is running and the closed-browser test passes.

Stage 3 synthesis uses a shared dynamic batch plan capped at five first-pass rounds. Existing generated ranges stay intact; remaining pages are divided across the remaining rounds. Each batch uses at most two simultaneous model requests. Parent-requested revisions are separate from the first-pass round count. The preview, approval, page ranges and generation use the same plan.
