# Studio audit and proposed next stages — 9 December 2026

## Verified starting point

GitHub HEAD: c80461f4dbb7ecd5e4dea2559f78206d843f6570.
Sites HEAD and deployed version 32: fba955847be6c3f5e19370b0d20ef4f231a3266f.
Deployment appgdep_6b1908d7bc9c81918e13574f75b4fc88 succeeded.
Owner-only custom access is unchanged. Live configuration reports background=true and ready=true. Production logs show successful worker polling. The local checkout is not the external systemd service host; no restart test was repeated.

Read the current source, live briefs, version history, feedback, latest jobs and production errors. No new parent edit through the planner appears in the inspected real drafts. Its only observed live result remains the unpublished background-colour fixture; this is not proof of general creative scope selection. The last-day error query showed favicon 404s and a canceled catalog request, not new provider failures. The log API's 100-event cap is dominated by worker polling and cannot establish complete historical coverage.

## Concrete regression fixed

On an older book without studio.scriptPages, a text edit wrote only the changed page into that map. Both later processing and the UI then treated the map as the complete script. A four-page fixture reproduced a one-page map. The edit commit now seeds the whole existing script before changing a page. Two consecutive edits test retained page order/count, a locked saying on the last page, untouched pages and version history. No existing story data needs a migration for the inspected drafts.

## Outstanding creative mismatch

Three Little Pigs draft 93546211-561e-4bb1-a6fb-31511f0e6dba, version fffb05bc-5761-4789-9d42-eae48042e77f, predates the planner deployment. The parent's request says the eldest escapes to the middle brother and both escape to the youngest. The saved visual revision notes describe these escapes, but the actual English and Vietnamese passages on pages 3 and 4 still say the wolf eats the pigs. The old artwork-only flow preserved the wrong narration. This request is not fulfilled. Artwork notes alone also do not prove that the requested wind and escape animation looks right.

Do not publish this draft as corrected. Address the narrative and scene continuity together, including downstream unbuilt pages, through the storyboard checkpoint where needed. The current edit planner cannot change unbuilt pages. Preserve the parent's intended ending and exact sayings. No real book was regenerated during this audit.

## Timing evidence

| Run | Total saved job interval | Known generation / execution | What cannot be separated |
| --- | --- | --- | --- |
| Background-colour fixture 90a54261-249a-4f78-800d-187d31d07848 | 24.183 s | No changed narration hashes | Queue, planning, render and task durations are not stored separately in this job |
| Pigs escape edit 5e08c4b6-19e4-4613-a810-1686d00a9be0 | 564.551 s | Final generation run 221.388 s; page 3 168.831 s, page 4 215.857 s in parallel | Earlier 341.068 s includes unknown wait/recovery; final 2.095 s includes job wrap-up/audio check. Do not call these queue-only or narration-only durations |
| Cinderella final batch 16eaa2cf-aaf5-4439-aee6-3c6c8e059c1c | 316.664 s | Final generation 200.311 s; page 11 192.650 s; page 12 reused | 74.700 s before generation and 41.653 s afterward are mixed intervals |

A future small observability change can persist claim, plan, frame-request/return, task and narration timestamps in existing job state. Label frame round-trip time honestly: it includes transport and worker rendering. No separate telemetry framework or model calls are needed.

## Proposed extension — requires parent greenlight

Keep the existing parent checkpoints and single comment interface. Reuse jobs, leases, saved task results, dependency ordering, exact-version commits, frame rendering, scope validation and narration hashes. Do not wrap replay, approval or publication in planner calls.

1. **Story drafting and adaptation.** One main task proposes a complete bilingual story at runtime and records source variant, ending, exact sayings and actions. Ask only about a material unresolved source choice. For revisions, plan affected passages and downstream scenes; use bounded page work only when it helps. Assemble both languages and verify locked text before checkpoint 1A. Keep scene direction separate at 1B. Evidence: a real escape-versus-eaten correction updates both languages and later continuity; untouched text stays intact; a quote-conflict case asks a question without edits. Do not claim source retrieval exists today: current source telling is model-proposed and explicitly unverified.

2. **Shared visual world.** Establish one accepted cast/asset reference shared by page workers. Reuse current visual proposals and prototypes; split cast, prop or motion work only for an actual independent need. Keep checkpoint 2. Current page workers receive shared brief/prototype information but redraw their own layers; references do not enforce reuse or continuity. Evidence: the same character is recognizable in two distinct actions; parent feedback changes the intended asset without silently changing the accepted story. Any inspection call must catch a concrete defect before presentation and justify its cost.

3. **Playable page synthesis.** Plan each review batch from the accepted story and visual world, declare the assets and continuity dependencies each page needs, then reuse the existing two-worker limit and saved partial pages. Assemble and validate the batch before showing it. Keep dynamic review ranges and at most five initial rounds for new books. Existing historical boundaries may already exceed five. After presentation: Suggest an edit or Approve, with no paid batch critique loop or redraw after approval. Evidence: a multi-page escape sequence preserves cast and props across pages; a failed sibling resumes without repeating successful pages; a closed browser does not block completion.

4. **Narration and exact-version handoff.** Derive recording tasks in code from final text, language and supported delivery hashes. Do not add an LLM planner for deterministic audio work. Add bounded transient narration retry using saved successful clips, preserving clear auth/content failures. Keep full-book review and explicit exact-version publication. Evidence: visual edits make zero TTS calls; one spoken passage change records only that new hash; old versions remain reviewable and publishable; the shelf stays unchanged until the parent publishes.

Start with stage 1 and its concrete Pigs mismatch, then stage 2, then stage 3. Stage 4's cache logic already exists; improve only the missing retry/assembly behavior. No new UI design or broad migration is included in the regression fix.

## Limits of this audit

Deterministic workflow tests prove the recorded application behavior, not model judgment, illustration quality, spoken quality or parent acceptance. No current full-book visual/motion/listening pass was performed. Existing books and publication choices are preserved. Interrupted provider calls may still be billed twice. Client errors cannot be delivered during a total network outage.

## Fix deployment and live acceptance check

Site version 33 / source 9e1020bb391757a441ab3029eefd80afe61e146e deployed successfully as appgdep_6b191723e1e48191a395341c3da9b018 with environment revision 4 unchanged.

Real-provider job 6e30fb43-96eb-49b3-af00-6853a63a44bf completed in 23.234 seconds on the existing unpublished QA draft. To reproduce the legacy condition, the fixture's script override map was removed before submission. The request changed only page 2's bilingual title to “After the Rain” / “Sau cơn mưa”. The real planner selected page 2 alone, and exact story comparison found only those title changes. All three script pages were retained. Audio hashes changed: zero. Prior version preserved, publication still null. No real family story was changed and no new TTS was needed.

The workflow suite and batch suite passed; production build passed. Browser opening reached the private sign-in gate. Verification used authenticated APIs and the deployed external worker, not a browser presentation check. This narrow live result does not establish general scope judgment or creative correctness. Phase polling was too coarse for separate queue/planning/execution times; this text-only task needed neither rendering nor new narration.
