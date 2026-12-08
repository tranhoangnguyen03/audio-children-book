# Runtime story production

The established-story route requires only a title and optional parent preferences. Custom-story entry is disabled. No title-specific story packages or branching templates ship with the application.

The server calls an OpenAI-compatible streaming Chat Completions endpoint. Configure STUDIO_API_BASE, STUDIO_MODEL and secret STUDIO_API_KEY in Sites environment settings. The key never reaches browser code. Requests carry the saved brief, current checkpoint, prior decisions and parent feedback.

1. Generate a complete bilingual script and a proposed source telling. The parent approves or requests changes.
2. Generate every scene action plan from the accepted script; the parent reviews the complete proposal.
3. Generate original paper-layer cast, asset and motion studies from the accepted storyboard. Rendered frames are submitted for model visual review. Failed reviews trigger up to two focused revision attempts, with the actual rendered frames and critique sent back to the model. Approval stays disabled until the illustration check passes.
4. Generate two playable pages per batch using exact approved narration. Rendered frames undergo the same review. Generate only missing narration, using the existing audio cache.
5. The parent reviews playback and audio and chooses an exact saved version for the bookshelf. Runtime generation never approves or publishes.

Generation runs while the browser request remains open and streams status. Keep the tab open. Failed model calls preserve earlier saved work. A brief revision check prevents overwriting concurrent work. After a lost connection, refresh to inspect saved state before retrying.

Limits: this model connection has no runtime web search. Source descriptions are explicitly model-proposed, not verified citations. Image-based QA samples rendered states and does not prove continuous animation or spoken narration. The parent playback/listening review remains required. API provider failures are surfaced without replacing saved work with canned content.

Upstream edits mark later checkpoint work out of date. Rebuilding from a changed storyboard starts at the first batch; older saved versions remain available. Illustration checks are tied to both the saved version and the inspected page pair. A resumed check reuses saved artwork, and the narration action generates only missing recordings.

For an existing playable batch, frame-guided revisions return artwork only for the pages that need changes. The server keeps narration, titles, reveal labels and untouched pages exactly as saved; the revised pair must pass a fresh visual review.
