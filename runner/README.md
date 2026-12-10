# Papercraft background worker

For independent hosting without Sites, use [the standalone guide](../docs/self-hosting.md) and the service files in `selfhost/`. The instructions below describe the existing Sites deployment.

Deployment note: the production Site has background mode enabled and an external service worker. The source checkout is not that service host. For a new installation, keep background mode OFF until the service is installed and verified.

## What runs independently of the browser

The parent submits a checkpoint job to the Site's D1 database and receives its ID immediately. A separate Node service claims it. Closing Studio does not close the worker's request. Reopening finds the stored job and polls its progress.

The job includes generation, the existing prototype-only inspection/revision flow, and missing narration. Playable review batches have no model review or automatic redraw. Dynamic batching targets at most five initial rounds while preserving existing boundaries; two concurrent page requests is a separate limit. Each batch stops for parent approval. Nothing approves or publishes a story automatically.

Completed pages and narration are saved as before. A worker renews a 90-second lease every 15 seconds. On a crash, a replacement claims the expired lease. If an earlier model request is still active, it waits for the existing five-minute request window to expire before resuming. Completed generation results are identified by job/round ID and reused even if the worker lost the success response. Unfinished model calls may need to run again; providers do not offer an exactly-once billing guarantee. Temporary model/network failures retry up to three times with saved backoff. Authentication and content errors stop. Narration-provider failures currently stop for retry; they do not use the model retry policy. Planned edits retain successful page tasks through sibling failure, use worker-rendered context, and commit one combined version.

## Install on an always-on Linux server

Requires Node 22 or newer, outbound HTTPS, and a service account named `papercraft`.

1. Check out this repository at `/opt/papercraft`; run `npm ci --prefix /opt/papercraft/runner`. The worker only needs its own dependencies, not the website build dependencies.
2. Store the three settings below in `/etc/papercraft/worker.env`, readable only by the service account/root. Set the same `STUDIO_WORKER_KEY` as a secret in Sites. Do not put values in Git, browser code, or command-line arguments.
3. Install `runner/papercraft-worker.service` in `/etc/systemd/system/`, then run `systemctl daemon-reload` and `systemctl enable --now papercraft-worker`.
4. Verify the service can claim jobs through the private Site, then set `STUDIO_BACKGROUND_JOBS=true` in Sites and deploy. Keep it disabled until this verification is possible. Run one small fixture job; close the browser, verify completion through a new request, then repeat with a worker restart. Do not regenerate an existing story just to test deployment.

Settings:

- `STUDIO_SITE_URL`: the existing HTTPS Site origin.
- `STUDIO_SITE_TOKEN`: the Site's supported service access bearer, obtained through Sites. It is sent only to that Site in `OAI-Sites-Authorization`.
- `STUDIO_WORKER_KEY`: a random shared secret for the worker endpoints, also configured in Sites. This grants no publication action.

The service emits job ID, phase, status, and errors to its logs. It never logs credentials or story text. Use `journalctl -u papercraft-worker` to inspect operation. No inbound port is needed.

## API and rollout

- Parent: `POST /api/drafts/:id/jobs`, `GET /api/drafts/:id/jobs`, `GET /api/jobs/:id`.
- Worker: authenticated `POST /api/worker/claim`, `/heartbeat`, `/advance`.
- Job submission is idempotent by request ID, and only one queued/running job per draft is accepted.
- The live fallback remains the existing browser-driven flow until `STUDIO_BACKGROUND_JOBS=true` and the worker secret exist.
- Queue migrations are schema-only. Disabling background mode does not delete queued jobs or output; stop submissions and drain active jobs before removing the worker.

## Verification

`node tests/workflow.mjs` uses deterministic fake providers and exercises the real queue/API/store paths: submit/readback, duplicate submission, editing lock, worker authentication, exclusive lease, expired lease, restart after a saved model result, and reuse without extra model calls. The normal two-page approval, caching, partial-page recovery and narration tests run alongside it. Native canvas rendering uses the same scene and frame-capture modules as the browser.
