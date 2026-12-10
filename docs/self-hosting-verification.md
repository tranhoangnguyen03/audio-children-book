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
