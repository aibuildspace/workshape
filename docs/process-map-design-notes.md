# Process map vision

Open the [wireframes](./process-map-wireframes.html) for six connected views: department list, whiteboard, box settings, review, AI proposal, and narrow screen.

These are **design proposals**. They use Workshape's current concepts and permission model, but some interactions shown below still need implementation. The current [product purpose](./product-purpose.md), [technology review](./technology-review.md), and code remain the source of truth for shipped behavior.

## Product boundary

A department **process map** describes how work happens and can be approved as context for AI. It does not publish an **app**, execute routing, grant access, or alter existing cases. An app has its own draft, preview, authorized publication, versioned intake, and case history. Keep those two states and actions distinct in labels, data, and permissions.

## Screen contract

| View | Primary job | Keep visible | Reveal on demand |
| --- | --- | --- | --- |
| Department processes | Find or start one map | Name, purpose or step count, draft/approved state, one open action | Full history and details |
| Whiteboard | Arrange the flow | Process name, draft state, boxes, links, save and review | Add arrows on hover/focus; box settings in dialog; link editor on selection |
| Box settings | Edit one step | Type, owner, description; decision paths when relevant | Resources and linking only when useful |
| Review | Resolve blockers | Actionable issue, affected box/path, approval state | Full explanation when opened |
| AI proposal | Judge suggested changes | Current/proposed difference, uncertainty, apply/dismiss | Full structured draft before applying |
| Narrow screen | Read and edit the same flow | Step order, kind, owner, path summary, actions | Canvas as an alternative view |

## Current implementation and proposed next steps

| Area | Current slice | Proposed in wireframes |
| --- | --- | --- |
| List | Department Processes has searchable rows, state, and New process | Keep one clear open action and refine row copy consistently |
| Canvas | Drag boxes, connect handles, edit labels in place, add via hover/focus arrows, undo/redo | Continue reducing persistent chrome; keep the diagram readable at normal zoom |
| Settings | Centered dialog edits type, owner, detail, decision paths, resources, and existing links | Show only fields that apply to the selected kind; keep the footer compact |
| Review | Findings open the affected box, link, or question. Link details stay inside Review while a person edits them. | Refine finding wording with pilot participants |
| AI | The comparison shows added, changed, and removed boxes and links, with unresolved questions and the full proposed process available | Check which comparison details people use in a real pilot |
| Mobile | Text view opens at 640 px or below. It shows boxes in flow order with their owners and outgoing links, and supports editing with the same draft controls. | Check how pilot participants move between Text view and Canvas |

## Interaction rules

1. **One main task at a time.** The department list helps find a map. The whiteboard edits the flow. The settings dialog edits one box. Review and AI proposals are temporary, focused surfaces.
2. **Direct manipulation with a text equivalent.** Dragging and hover arrows are conveniences. Keyboard focus reveals the same arrows; the text view and named-link form cover boxes and links. Moving a box must have a keyboard path.
3. **No hidden save.** Draft edits remain unsaved until Save draft succeeds. Leave the person's input intact on recoverable errors. Show the saved revision and any draft changes without implying that approval has already happened.
4. **Review points to the repair.** A finding opens the relevant control and focuses the field when possible. The editor chooses and applies the repair.
5. **AI stays reviewable.** Suggestions are structured data. The person sees changes and questions before applying them to a draft. Applying a suggestion is separate from approval for AI context and from app publication.
6. **Approval has a human owner.** Only the authorized department admin may approve a saved, review-ready map for AI context. Resource links do not confer access to the referenced records.

## Suggested development slices

1. **Review navigation (implemented).** Findings focus box and link controls, and the text view form opens with the affected box selected.
2. **Proposal comparison (implemented).** Compare the proposed map against the current draft. Review box and link changes, original and proposed field values, and questions before applying.
3. **Text-first narrow view (implemented).** Add and edit boxes and links in Text view. Switch to Canvas to arrange the same map and return to the previous pan and zoom in that editing session.

For each slice, verify department membership, stale revisions, saved-versus-approved state, and that an approved map does not change an app definition, case, or access decision. Include a browser pass for the normal entry point, keyboard flow, and narrow layout.

## Decisions to validate with users

- Whether approval should be labeled **Approve for AI context** everywhere, so it cannot be confused with publishing an app.
- Whether a process map should ever become a starting draft for an app, with an explicit review step and no automatic routing.
- Which review issue wording helps a process owner fix a branch fastest in a real pilot.
