# Independent self-hosting

## What runs

Two processes use the same application logic as Sites:

- `selfhost/server.mjs`: password-protected HTTP API and static frontend; SQLite at `STUDIO_DATA_DIR/studio.sqlite`; recordings at `STUDIO_DATA_DIR/audio/`.
- `runner/worker.mjs`: claims durable jobs over HTTP, renders paper frames natively, advances generation, and renews leases. It can restart independently of the browser or server.

Only the server opens SQLite. Run one server per data directory. Database writes use transactions and the existing job leases. This is a single-host, single-family setup; it does not implement per-user accounts, shared editing permissions, clustered servers or high availability.

Use Node 24 LTS. Native canvas dependencies are pinned in runner/package-lock.json. Supported installation targets are those supported by @napi-rs/canvas; the verified target is Linux x64. Windows/macOS service installation has not been verified. Node/npm commands avoid shell-specific application logic, but README copy commands assume a Unix shell.

Follow README.md for installation. `npm ci` installs the repository's full development toolchain; `selfhost:build` bundles only shared server modules and requires no Sites tools. It leaves the Sites build path intact. Re-run it after editing server TypeScript. No compiled bundle or private database is checked in.

## Configuration and access

Copy `.env.example` to `.env` and keep it private (on Unix: `chmod 600 .env`). Node's `--env-file` reads it for npm self-host commands. Existing shell environment variables take precedence.

| Setting | Purpose |
| --- | --- |
| STUDIO_ORIGIN | Exact browser origin (or comma-separated list of origins), without a path; default http://127.0.0.1:3000 |
| HOST / PORT | Listening address and port; default 127.0.0.1 / 3000 |
| STUDIO_DATA_DIR | Persistent database/audio directory; resolve relative paths from the working directory |
| STUDIO_PASSWORD | Shared family password (password-only browser sign-in) |
| STUDIO_WORKER_KEY | Separate server/worker secret; minimum 24 characters |
| STUDIO_SITE_URL | Worker destination; local HTTP origin or your HTTPS origin |
| STUDIO_API_BASE / STUDIO_MODEL / STUDIO_API_KEY | HTTPS OpenAI-compatible endpoint ending in /v1, model and credential |
| ELEVENLABS_API_KEY | Narration provider credential; existing configured female voice |

The standalone server enables background jobs. Start the worker too; otherwise submitted jobs remain queued. Missing provider credentials do not prevent reading existing books; generation reports that configuration is missing.

All pages, audio, API and MCP routes require authentication. Browser access uses a password-only sign-in form (`/login`) that sets an `HttpOnly`, `SameSite=Lax` session cookie. The worker secret authorizes only `/api/worker/*`, not parent publishing. Same-origin checks remain on browser mutations. `/mcp` and `/api/studio` accept authenticated JSON POST requests with `Authorization: Bearer <STUDIO_PASSWORD>` (or a session cookie). No OAuth/ChatGPT plugin registration is included.

Keep the default loopback binding for local-only use. To access the service from another device, use HTTPS through a reverse proxy and set STUDIO_ORIGIN to that HTTPS origin. A sample Caddy configuration is in selfhost/Caddyfile.example. Keep the Node listener on loopback, avoid public port 3000, and leave the Authorization header intact. The proxy must support streaming responses and long model calls (up to five minutes); do not buffer or impose a short response timeout. Do not expose a Sites development preview with mock auth as a private server.

## Always-on Linux installation

Install Node 24 and clone the branch/release to `/opt/papercraft`. Then run the README install/build commands there. Create a dedicated unprivileged account and data directory:

```sh
sudo useradd --system --home /var/lib/papercraft --shell /usr/sbin/nologin papercraft
sudo install -d -o papercraft -g papercraft -m 700 /var/lib/papercraft
sudo install -d -m 700 /etc/papercraft
sudo install -m 600 .env /etc/papercraft/selfhost.env
```

Edit `/etc/papercraft/selfhost.env` to use `STUDIO_DATA_DIR=/var/lib/papercraft`. Set the browser origin and worker URL for this host. The service manager reads this root-owned file; it does not need to be readable by other users. Ensure `/opt/papercraft` is readable by the service user and `/usr/bin/node` is your Node 24 executable (adjust ExecStart if needed).

```sh
sudo install -m 644 selfhost/papercraft-app.service /etc/systemd/system/
sudo install -m 644 selfhost/papercraft-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now papercraft-app papercraft-worker
```

Inspect `journalctl -u papercraft-app -u papercraft-worker`. Service files restart failed processes; they do not provision a VM, DNS, TLS or provider accounts. Caddy is optional and installed separately. These files have not been installed on a remote host by this change.

## Export and import

A workspace archive is a **directory**, not a zip: `manifest.json` plus `audio/<hash>.mp3`. Zip it yourself if needed. It contains private content; keep it outside Git and protect it as you would the database. It includes all drafts, saved versions, feedback, exact sayings, review/publication state and cached narration. Illustration layers and animation are embedded in saved story JSON. The repository supplies the static reader/renderers and bundled Little Red sample. Arbitrary externally linked prototype images remain URLs; the exporter does not crawl external sites.

Live job rows/leases, provider credentials, server configuration and browser-local preferences are excluded. Finish queued/running jobs before export; export rejects active jobs. Do not edit during a remote export. Failed-job diagnostic fields in briefs can remain, but jobs cannot resume from an imported archive; submit a fresh request. For recovery of an interrupted job on the same host, restart against the original data directory instead of importing.

Local export uses a SQLite read transaction and copies each recorded audio object with a checksum. No model or narration calls occur.

```sh
npm run selfhost:export -- ./backups/first
npm run selfhost:import -- ./backups/first ./restored-data
```

Import requires a **new, nonexistent directory**. It does not merge or overwrite a live workspace. It validates audio checksums, table columns, foreign keys and version ownership, and prepares the new directory before making it available. Stop app/worker, point STUDIO_DATA_DIR at the restored directory, then restart both. Published versions keep their published state; unpublished versions stay unpublished. Test the restored reader and cached audio before removing any old data.

To transfer from Sites later, the same archive format supports a read-only HTTP export:

```sh
node --env-file=.env selfhost/archive.mjs export-url https://YOUR-SITE ./backups/from-sites
```

Set `STUDIO_EXPORT_SITE_TOKEN` privately in the environment from the supported Sites service-access mechanism. For another standalone instance, use `STUDIO_EXPORT_PASSWORD=YOUR_PASSWORD` instead. Do not put credentials in the command or URL. The source must be idle. This reads drafts, every saved version and their cached recordings through existing APIs; it does not modify or publish anything. It detects changed draft records and aborts rather than accept a mixed export. HTTP export transfers recordings referenced by saved versions; local export also includes other narration-cache rows. Imported narration cache timestamps from HTTP exports reflect export time because the source API does not expose the originals. Production export was deliberately not run for this change.

## Updates and recovery

Before updating: finish jobs, stop the worker, export a backup, stop the app, then update code. Run `npm ci`, `npm ci --prefix runner`, and `npm run selfhost:build`; start app then worker. SQL migrations run once at app startup inside transactions. If an update fails, use the previous code with a separately restored pre-update archive; do not assume reversing a SQL migration is safe.

## Automated Cloudflare R2 backups

Set `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, and `R2_SECRET_ACCESS_KEY` (plus optional `R2_RETENTION_COUNT=30`) in `.env` and run `npm run backup` (or `node --env-file=.env selfhost/r2-backup.mjs backup`). Each run takes a consistent SQLite snapshot with `VACUUM INTO`, gzips and uploads it under `snapshots/`, uploads only new `audio/<hash>.mp3` files under `audio/`, updates `latest.json`, and prunes snapshots past retention.

Example systemd units are provided in `selfhost/papercraft-backup.service` and `selfhost/papercraft-backup.timer`. To restore into a **new, nonexistent directory**:

```sh
node --env-file=.env selfhost/r2-backup.mjs restore ./restored-from-r2
```

Disk-full/provider/network errors require fixing the underlying problem and retrying unfinished work. Completed job outputs and recordings are reused. Exactly-once provider billing across a crash is not guaranteed. Keep an off-host copy of backups; the source repository is not a data backup.

## Verification scope

`npm test` covers the existing workflow, scope restrictions, clarification, sibling failures, saved-output recovery, narration caching and explicit publication. `npm run test:selfhost` starts real Node processes on loopback and uses a temporary SQLite/audio directory. It blocks external provider calls, feeds fixed streaming model replies, and uses existing MP3 bytes as cache fixtures. It verifies HTTP authentication, origin checks, a queued edit surviving server restart, native worker rendering, exact limited changes, review/publication separation, old-version access, local and HTTP export/import, audio bytes/ranges, and rejection of corruption/overwrite.

These tests prove transport, persistence and workflow behavior; they do not prove model creativity, translation quality or narration quality. The sample audio does not match fixture text. Browser interaction, public HTTPS/proxy operation, remote systemd installation and live-provider generation are separate checks.
