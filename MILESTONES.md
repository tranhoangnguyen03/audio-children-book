# Family story library

| Milestone | Outcome | Acceptance |
| --- | --- | --- |
| 1. Story library | Bookshelf, reusable reader, faithful Red Riding Hood, English/Vietnamese female narration, favourites, device progress. | Open, listen, leave, and resume the same passage. Delivered. |
| 2. Complete creation and approval | Papercraft Studio in ChatGPT connected to saved briefs, immutable playable versions, female narration, agent inspection, parent feedback, and exact-version approval. | Save an idea, refine it, create a preview, revise it, and approve the exact reviewed version. Drafts stay off the shelf; later edits preserve the approved version. |
| 3. Prove reuse | A second full story with a different setting and interactions, created with the same workflow. | Complete the creation/revision/approval/update loop without rebuilding the app. |
| 4. Grow the collection | Search, collections, family preferences, cross-device progress, and a queue of stories to make. | Manage many stories and resume reading across family devices. |

Milestone 2 combines the former parent-drafts and connected-studio milestones. It must be evaluated as one end-to-end flow.

## Front doors

- Child: bookshelf → approved story → read/listen in English or Vietnamese.
- Parent: Parent workspace → save an idea → copy its studio request → open Papercraft Studio in ChatGPT → refine and make it → return to version preview and review.
- ChatGPT: invoke Papercraft Studio with an idea or saved draft ID. Tools read and save the same records used by the website.

## Draft and publication rules

Briefs and feedback live in D1. Each story version stores immutable text and authored paper layers. Narration files live in R2 and are reused by voice/model/language/text hash. The seven-page original Red Riding Hood remains available as a bundled story.

The agent creates a version, finishes narration, inspects the actual preview and records review evidence. Only the latest reviewed version for the current brief can be approved. Parent feedback marks the affected version as needing changes. Editing the brief invalidates approval of versions built against the previous brief. None of these actions replaces the published version until the parent selects Add version to library.

Only the parent website exposes publication. The MCP tool list has no approval tool. The site remains owner-private and relies on Sites authentication. The parent workspace is a workflow separation, not a separate child account or parental PIN.

The original skills-only Papercraft Studio plugin keeps its identity and now directs family stories to the connected workflow. The Site's canonical private Papercraft Studio plugin contains the same craft skill and the live draft tools. Existing standalone paper-film and diorama guidance remains available.

## Supported story format

New stories use data-only paper layers: custom SVG paths grouped into hinged pieces, with colour, depth order, position, pivot, stagger, gentle sway and beat-dependent reveals. Each page has matching English/Vietnamese passages and action labels. The shared reader supplies page turns, playback and restart. Arbitrary uploaded scripts do not run inside the parent workspace.

## Verification

The workflow integration check covers draft isolation, exact-version approval, stale-base rejection, saved feedback, brief revision checks, and preserving published versions during later edits. It uses a local SQLite database and does not simulate provider quality.

Browser checks cover creating and reloading a saved brief, opening playable previews, bilingual text and reveals. The original Lantern and Firefly sample is an unpublished review draft. Its first visual review caught missing family lights during the reveal and an incorrect final firefly count; a second version corrects both.

Local preview and production data remain separate. Approvals used by automated checks affect local test records only. User-facing sample drafts stay unpublished until the parent approves.
