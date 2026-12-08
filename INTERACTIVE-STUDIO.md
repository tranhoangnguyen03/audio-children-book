# Interactive story studio

The parent works on the current artifact, not a feedback form after production.

- Established-story entry: title and optional preference. Studio prepares all checkpoint fields at runtime. Custom stories remain disabled.
- Story & script: paired English/Vietnamese passages, page title, source brief and exact locked sayings. Direct edits save proposed storyboard changes.
- Scene direction: separate starting state, action, interaction/prop contact, trigger and visible result, beside current artwork when available.
- Visual world: palette presets and colour pickers, material, character identity and actual image references. Historical approvals are preserved; absent image references are labelled.
- Playable batches: two-page selection, in-place reader starting at the chosen page, scoped direction, exact-version batch acceptance.
- Review & publish: review checklist and publish control for every saved version. Publishing changes only the shelf pointer.

Each checkpoint has relevant steering prompts and saved page-scoped direction. On phones, a persistent steering button opens the direction panel. The server calls the configured model using streaming Chat Completions. The parent reviews complete proposals and can request changes in place. No copy/paste handoff is needed. Sources are proposed from model knowledge, not claimed as independently retrieved. See RUNTIME-STUDIO.md for deployment and verification limits.

Proposed page, scene, style and acceptance data live in brief.studio and are exposed through get_story_draft. The runtime incorporates the accepted script, scene plan and visual prototypes into each playable batch. Saving or accepting a checkpoint never publishes. Exact quote edits cannot silently remove the accepted wording. Concurrent stale saves fail and ask for refresh.

QA covers saved decisions, exact sayings, fresh runtime generation, rendered illustration frames, parent review and shelf isolation. Runtime does not claim that sampled frames prove continuous motion or narration quality.

## Checkpoint 3: parent decision

Each playable pair has exactly two review actions: Suggest an edit and Approve these pages. No model illustration review, review pass flag, narration readiness, or automatic repair loop gates batch approval. Historical batch QA reports do not override the parent. Approval records the chosen pair and moves to preparation of the next pair; it never redraws the approved pair. A parent-requested edit generates one revised proposal. Basic data validation still protects rendering and locked narration without paid review calls. Missing narration remains visible and must be finished before publishing the book. Prototype review at checkpoint 2 is unchanged.
