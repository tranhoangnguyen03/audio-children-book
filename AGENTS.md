# Working on Papercraft Studio

Read README.md, docs/self-hosting.md and docs/edit-workflow.md before changing runtime behavior. Use a branch and the standalone local setup. Never use the production Site as a test target or change its access settings without a separate request.

## Code map

- public/: actual studio, reader, animation and bookshelf UI.
- server/: shared workflow, prompts, edits, jobs, validation and narration cache.
- selfhost/: Node HTTP server, SQLite/local audio adapter, backup/restore and Linux services.
- runner/: browser-independent worker and native frame rendering.
- app/, worker/, vite.config.ts: existing Sites/Cloudflare deployment adapter.
- drizzle/: ordered SQL migrations shared by both storage paths.
- tests/workflow.mjs: core outcomes with deterministic providers.
- tests/selfhost.mjs: real local HTTP/server/worker and backup round trip; no paid providers.

Run `npm ci`, `npm ci --prefix runner`, `npm run selfhost:build`, `npm test`, and `npm run test:selfhost`. Read docs/self-hosting.md for configuration. Rebuild after changing server TypeScript; public assets are served directly. Tests need no .env or real keys.

Keep one natural-language comment interface. The viewed page supplies context, not a scope restriction. Preserve exact supplied sayings, bilingual meaning, accepted story variants and existing versions. Tấm Cám uses the child-friendly ending without Tấm’s revenge. Publication always requires the parent's explicit choice of an exact reviewed version.

Do not add approval gates, paid critique loops, hidden redraws or architectural migrations without authorization. Reuse saved outputs and cached audio. Keep secrets, database files, exports and private story/audio data out of Git. Distinguish deterministic tests, real-provider evidence, browser inspection and parent acceptance in reports.
