# Multi-Tenant & Hardening Plan

**Status:** **Implemented** (Step 3 complete on `main`).

## Final Architecture & Decisions

1. **Tenant unit (`1B` — Individual accounts + shared founder aliases):**
   - Each signed-up user gets an isolated bookshelf and Studio workspace (`users` table; each `draft` owned by one `user_id`).
   - All existing founder drafts, saved versions, feedback, and published books remain owned by `id = 'admin'` (`username = 'bamemeo'`), with login aliases `nguyen`, `giang`, and `bamemeo` sharing the initial `STUDIO_PASSWORD`.

2. **Cost protection & usage tracking (`2C + 1A` — Invite-code signup + full ledger, no limits/guards):**
   - Signups require a valid admin-issued **invite code** (`/signup`).
   - Approved accounts have no quota caps or active-job concurrency guards; all LLM calls (calls + input/output chars), new ElevenLabs TTS clips (excluding cache hits), and saved versions are recorded per user in `usage_events` (including background worker executions).

3. **Visibility & sharing (`3B` — Private + revocable share links, ready for `3C`):**
   - Books default to `visibility = 'private'`.
   - Published books can generate and revoke read-only share links (`/reader.html?share=<token>`), exposing `/api/shared/:token` and `/api/shared/:token/audio/<hash>.mp3` strictly for that book's published recordings without Studio access.
   - `visibility` (`'private' | 'unlisted' | 'public'`) supports a future `3C` public showcase shelf with zero schema changes.

4. **Domains (`4A` — Shared app across domains):**
   - `story.davidustranus.space` and `story.h2giang.space` serve the same app and isolate content by signed-in account.

5. **Authentication, onboarding & admin (`5A`, `2A`, `Clean start 1A`):**
   - Login (`username`, `email`, or alias + password) uses Node `scrypt`, 30-day persistent `HttpOnly` sessions (`sessions` table), **Sign out** (`POST /logout`), failed-login rate limiting (`10` failures per IP / 15 min → `429`), and one-time 24h password-reset links (`/reset?token=...`).
   - Brand-new accounts start with an empty bookshelf and a bilingual 3-step onboarding card (`Create your first story` → `/studio.html`).
   - Admin view in Studio (`/studio.html?admin=1`, visible only to `role = 'admin'`) + CLI (`npm run admin`) manage invite codes, per-user monthly & all-time usage stats, account enable/disable, and reset links.
