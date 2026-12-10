# Papercraft Studio

A bilingual English/Vietnamese story studio and bookshelf. A parent names an established story, reviews runtime proposals, suggests changes in one comment interface, and explicitly publishes a chosen version. Custom-story creation is disabled.

## Independent self-hosting

The repository includes a standalone Node server, SQLite database adapter, local audio storage, durable generation worker, Linux service files and workspace export/import. It does not require Sites, Cloudflare, ChatGPT login or a browser left open. Model generation and female narration still use your configured external providers.

Use **Node 24 LTS** and npm. From a fresh clone:

```sh
npm ci
npm ci --prefix runner
cp .env.example .env
```

Edit `.env`: set separate random `STUDIO_PASSWORD` (at least 16 characters) and `STUDIO_WORKER_KEY` (at least 24), then the model endpoint/model/API key and ElevenLabs key. Generate random values with your password manager. Never commit this file.

```sh
npm run selfhost:build
npm run selfhost:start
```

In a second terminal in the same checkout:

```sh
npm run selfhost:worker
```

Open http://127.0.0.1:3000/studio.html and sign in as `studio` with `STUDIO_PASSWORD`. The database and audio directory are created automatically. Keep **both processes** running; a browser is not needed for jobs to finish. Stop them with Ctrl+C. Restarting retains saved work; interrupted provider requests can still incur duplicate work.

Read [the self-hosting guide](docs/self-hosting.md) for Linux services, private remote access, backups, import from Sites, upgrades and limits. This is a single-family instance, not a multi-tenant service.

## Verify and collaborate

```sh
npm run selfhost:build
npm test
npm run test:selfhost
```

The last command starts real local server/worker processes in temporary directories, uses deterministic provider responses, and checks edits, restart persistence, publication, cached audio and export/import. It never calls production or paid providers. See [AGENTS.md](AGENTS.md) for the code map and contribution boundaries.

## Parent workflow

1. Storyboard: bilingual text and separate scene actions.
2. Visual world: shared style, character and asset prototypes.
3. Playable synthesis: dynamic batches, at most five initial review rounds; two page workers may run concurrently.
4. Full-book review, then explicit publication of the selected version.

At playable review the choices are Suggest an edit or Approve. Approval does not trigger a paid critique loop or hidden redraw. Older saved versions remain reviewable and publishable. Unchanged narration is reused by hash.

[Edit workflow](docs/edit-workflow.md) describes the implemented planners, recovery and limits. Storyboard revisions include unillustrated pages; visual edits target existing paper-layer pages. Visual planning and initial synthesis still use their existing generation flows.

## Existing Sites deployment

The Sites path remains in `app/`, `worker/`, `vite.config.ts` and `.openai/hosting.json`, with Cloudflare D1/R2 bindings. `npm run dev` and `npm run build` use that path; they are **not** the standalone commands above. Sites access settings and source publication are managed outside GitHub. See [the Sites worker guide](runner/README.md).

Git contains application/worker source, migrations, build scripts, tests and sample assets. It does not contain live drafts, private recordings, credentials, access grants or hosted service state. Back up workspace data separately. The included Little Red book and its recordings are static sample assets; later family books live in the database/audio store.
