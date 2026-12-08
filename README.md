# Papercraft Studio

A private bilingual story shelf and parent-led story workshop. Studio prepares an established tale at runtime; the parent approves or steers the script, scene actions, visual prototypes, and two-page playable batches. Custom stories are currently disabled.

## Run and check

Requires Node 22.13+ and the package manager in this checkout.

- Install dependencies with the project install workflow.
- `npm run dev` starts the Vinext / Cloudflare preview.
- `node tests/workflow.mjs` checks checkpoint gates, quote preservation, version publishing, artwork-only revisions, and resuming an interrupted page pair.
- `npm run build` builds the Worker.

Runtime bindings: `DB` (Cloudflare D1), `BUCKET` (R2). Apply the SQL migrations in `drizzle/` to an empty development database. Production uses Sites identity and hosting.

Set server-side secrets through the hosting environment, never in public JavaScript or Git:
- `STUDIO_API_BASE`: HTTPS OpenAI-compatible base URL, including /v1.
- `STUDIO_MODEL`: model ID.
- `STUDIO_API_KEY`: router authentication.
- `ELEVENLABS_API_KEY`: narration authentication.

Narration is generated once and stored by content hash. Unchanged recordings are reused.

## Preparation and recovery

The parent reviews two pages at a time, but the server asks the model for one page per call. Each validated page is saved before the next call. Continue preparation reuses partial pages when the source and direction still match. A changed brief starts fresh work.

The UI shows elapsed time, real server heartbeats, model-response activity, saved pages, and the current phase. Keep the tab open: this remains a request-driven workflow, not a background job queue. A lost connection may finish server-side; refresh saved work before retrying.

Each draft retains its last 40 generation runs in `brief.runtimeRuns`; the UI shows the latest eight. Records include run ID, stage, intent, model, start/end, elapsed time, status and error code. Production emits the same structured `studio.run` events. This is operational history, not a complete transcript or an analytics warehouse. It excludes API keys and full model prompts/responses.

## GitHub and hosting portability

Export source only. Do not commit local environment files, credentials, local databases, private runtime drafts, generated narration, or deployment archives. The source repository does not back up D1/R2 data.

Vercel migration needs a deliberate port:
1. Replace Cloudflare Worker environment imports and the Vinext deployment adapter with a supported Node/Next.js server.
2. Adapt database/storage calls or migrate D1/R2 records and audio to replacement services.
3. Replace Sites-specific identity while preserving private parent access.
4. Configure server secrets and verify streamed responses and resumable preparation.
5. Transfer stories, versions, feedback, review status and recordings; verify before switching the live URL.

Do not assume importing this repository into Vercel migrates data or fixes model timeouts.
