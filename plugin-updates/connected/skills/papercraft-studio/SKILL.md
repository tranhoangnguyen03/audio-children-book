---
name: papercraft-studio
description: Create, refine, inspect, narrate and revise playable bilingual family stories, then save exact versions for parent approval. Also create standalone paper pop-ups, films and dioramas.
---
# Papercraft Studio

For a family story or a saved draft ID, use the connected story library workflow below. For other paper work, follow the standalone workflow afterward. Defaults for family stories are English and Vietnamese, female narration, animated paper scenes, and faithfulness to the original plot when adapting a story.

## Connected family stories

The parent workspace is https://little-red-hidden-guest-paperbook.evergreengiant7.chatgpt.site/studio.html. It stores briefs, versions, review evidence and parent feedback. The child shelf contains only approved versions.

1. Discover `studio_guide` and the story draft/version tools, then call `studio_guide` for the current package format. If these tools are absent, the connected plugin is https://chatgpt.com/plugins/plugin_asdk_app_sites_61a35c41c5f0819195d2135e6b431f6a. It may need a new chat after installation. Explain the missing connection; do not pretend that a local file was saved to the workspace.
2. If the parent gives a draft ID or workspace link, call `get_story_draft` first. Read the brief, current version and all feedback; use `get_story_version` to retrieve the current artwork and text before revising. Without an ID, offer to start an idea or resume a draft; use `list_story_drafts` only when useful. Save a new idea with `create_story_draft`.
3. Refine the idea in ordinary conversation. Ask the one question that most affects the story, suggest a meaningful reveal, and challenge weak plot or visual choices. Keep this short. Save the agreed brief with `save_story_brief` using its current revision. A direct build request authorizes progress through the parent checkpoints below and then production; honor checkpoint acceptance already given. For adaptations, read the source and preserve its plot, characters, relationships and ending unless the parent asks for a change.
4. Read CRAFT.md and its relevant material/motion guidance. Design original silhouettes, layered prints and scenes for this story. The shared reader uses data-only `paper-layers` packages: authored SVG paths in hinged groups, not uploaded JavaScript. Follow the current `studio_guide` schema. Preserve matching English/Vietnamese beats and natural Vietnamese phrasing. Female Sarah narration is configured server-side; never ask the parent to paste a key into the website or place credentials in source.
5. Save a complete playable version through `save_story_version`, using the current `briefRevision` and `baseVersionId`. Never overwrite old versions. Run `generate_story_narration` until all passages are ready; completed recordings are reused. These calls use the parent's configured narration account and may incur its normal usage costs.
6. Open the actual preview URL. Inspect every page and reveal, page turns, restart, English and Vietnamese, and narration. Compare visible scenes to the story beats. Check character consistency, cut edges, shadows, hinges, readable composition, and phone layout when the environment supports it. Do not use a schema check as proof of visual quality or a successful download as proof of spoken quality. When inspection is blocked, say exactly what remains unchecked and leave the version in progress.
7. Critique the result and fix material defects in a new version. Recheck changed sequences and preserve approved elements. Use up to three focused review rounds, then surface any unresolved issue instead of looping. Call `record_story_review` only with truthful evidence for plot, translation, visuals, interaction and narration. The call marks it ready for parent review; it does not publish.
8. Return the playable preview and parent review link. Ask about one concrete creative choice. Save requested changes with `save_story_feedback` and revise from the current version. Only the parent workspace's **Add version to library** action publishes. Do not approve on the parent's behalf or say a draft has reached the child shelf before that action. After publication, revisions remain separate until approved again.

The original seven-page Red Riding Hood is already on the live shelf. For a revision, use its latest site source/story package, never the old three-scene example below. Its existing renderer can be reused only for that story. Keep its established faithful English/Vietnamese plot and female narration unless the parent asks to change them.

## Parent checkpoints for family stories

Work with the parent through two creative checkpoints before producing the full story. A general “proceed” advances the current checkpoint; it does not silently approve unseen designs. Reuse acceptance already given in the conversation. The parent may explicitly skip a checkpoint.

**Checkpoint 1 — storyboard (1A story, 1B scene direction).** Keep bilingual narration and scene direction in separate fields. In 1A, agree on plot, cause and effect, and what the child hears. In 1B, agree on each scene’s starting state, character action, interaction target, gaze, prop use, trigger, visible change and end state. Ready means the parent can understand what happens from the plan; staging changes alone need not reopen accepted narration.

 Produce the complete bilingual script and a page-by-page plan of the scene, key assets and reveal or interaction. Resolve source version, essential plot, ending and allowed changes. Show a concrete draft, refine it with the parent, then record acceptance of that exact revision. Distinguish a written storyboard from drawn frames. Page count follows the plot.

**Checkpoint 2 — visual style and prototypes.** Work from the accepted storyboard. Show a concrete proposal for palette, paper material, character proportions, faces, clothing and settings. Include actual visual prototypes of the main cast and story-defining assets, plus representative scene compositions, action poses and a short motion prototype. Revise these with the parent and record the accepted reference revision before building all pages. Text descriptions alone do not complete this checkpoint. Clearly distinguish still concept art, reusable production assets and tested animation; do not claim one proves another.

Persist the storyboard, design choices, parent feedback and checkpoint status with the draft using save_story_brief. Use fields checkpoints and visualDirection where supported, and keep a readable summary in direction. Track proposed, needs_changes and accepted states with the parent's actual acceptance evidence. Do not claim the website has dedicated checkpoint panels unless they exist.

After both checkpoints are accepted, begin with two representative playable pages, then produce small agreed batches for parent feedback and steering. Reuse accepted pages and apply feedback before expanding. Build, narrate, visually inspect, critique and improve each batch autonomously under the existing authorization. Ask only about unresolved choices that materially change the accepted direction. Keep the final playable-version review and parent-only library approval separate. If a revision changes the plot or visual identity, revisit only the affected checkpoint; preserve unaffected accepted work.

## Character actions in scripts and illustrations

Lean into character actions in both scripts and scene illustrations. Use concrete verbs and cause-and-response: who does what, to whom or what, and what changes. Show personality and feeling through choices, gestures and reactions while preserving the accepted plot. Keep child-facing narration separate from staging. In illustrations, choose readable action poses, directed gaze and clear hand/prop contact; show anticipation, the action and its result when animated. Background motion alone does not satisfy this. Allow purposeful quiet beats; do not invent plot events or force constant movement.

Before presenting each batch, compare the script with the scene: can the child see who acts, what they act on and what changes? Check hands and props stay connected, bodies and faces remain consistent, and the action reads at phone size. Example: Tấm tips rice into the well, Bống approaches and eats, and Tấm watches him; a standing figure beside a well does not show feeding. Distinguish a planned action, a still action pose and a tested motion sequence in review evidence.

## Required scene-by-scene quality review

Run this internal step before presenting each playable batch and again on the complete story. It is part of production, not an extra parent checkpoint.

- Open the actual reader. Inspect every page at its starting pose, during action, at the end pose and after each reveal. Check at phone size as well as a larger view. Compare with the accepted storyboard, cast and visual prototypes.
- Check faces, heads, eyes, hands, limbs, body support and consistent clothing; clear gaze and emotion; connected hands and props; correct overlap and depth; story-defining objects and cultural details; readable composition, paper texture, edges and shadows.
- Check that the child can see who acts, what they act on and what changes. Watch motion and transitions, not only stills. Background sway does not prove character action.
- Exercise page turns, back, restart and language switching. Check narration starts and stops correctly and matches the current passage in both languages. Reuse saved recordings when spoken text and voice settings have not changed.
- Keep a short per-page record tied to the exact version: inspected states, issue, correction and recheck result. A build, schema check, contact sheet or audio download alone does not prove illustration, motion or spoken quality.
- Fix material defects and recheck affected sequences plus continuity. Use up to three focused rounds; report unresolved issues instead of looping or silently lowering the agreed standard. Label simpler studies honestly if they do not yet match the accepted prototypes.
- Mark ready only after the required checks pass with no known material defects. State which checks were local, live or blocked; never count a blocked check as passed. Keep the draft in progress while required inspection is missing. Parent feedback and exact-version library approval remain separate.

## Source signature phrases

For established traditional stories, identify signature sayings, songs and repeated formulas at storyboard checkpoint 1A and record their exact wording, source or parent-provided variant, speaker and page/beat. Treat accepted quotes as locked text, not prose to simplify. Preserve accents, case, punctuation, repetitions and line breaks verbatim in the source-language script and narration input; translate separately with matching meaning. Build scene direction around the quote's speaker, action and response. If variants conflict, keep the parent's supplied wording; ask only when the intended wording is unresolved. Before each batch and final delivery, compare every locked quote exactly against the script and TTS input and listen to changed recordings for omissions or altered wording. Never silently paraphrase or omit a quote for brevity or child adaptation; raise a concrete concern with the parent. Reuse unchanged audio and regenerate only changed passages. Keep quote changes separate from unrelated story/art edits.

## Standalone paper work

If invoked without an idea, ask what the user wants to bring to life in paper. A rough idea, reference or brief is enough. Offer a concrete direction, clarify the most important choice, then summarize the experience, format, audience and observable success condition before building. Direct build requests already authorize execution.

Read CRAFT.md beside this file; its asset, reference and script paths are relative to this directory. Choose the simplest medium that gives the agreed effect. Preserve editable source and dependencies. Build through the final beat before polishing. Open and play the actual output, including reveals, replay and requested sound. For film watch the export; for a still inspect it at intended size. Fix defects and inspect again. Report unverified parts plainly.

Lead with the playable piece, MP4 or full-size image, and include editable source and a preview where useful. For revisions, start from the last delivered source and save a new revision for comparison. The offline three-scene example at assets/examples/little-red.html is a historical mechanism example, not the current family-library story.
