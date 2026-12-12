# Workshape UI review

The review used synthetic records and the local owner, employee, manager, and HR profiles. It covered sign-in, Home, Work, case review, the app register and editor, intake, department navigation and dialogs, process maps and landscape, the Library, Agents, team tools, Finance, Tables, Permissions, Administration, AI activity, and Management.

| Finding | Action taken |
| --- | --- |
| The process map’s add arrow hid as the pointer crossed the gap beside the box. The type chooser could be clipped by the canvas. | Keep the original arrow positions and bridge the gap with an invisible hit area. Show the arrows on hover, selection, keyboard focus, and touch. Open the type chooser above the canvas and return focus to the arrow when Escape closes it. |
| Adding a box reset the viewport. Focus could run before the new label was visible, and keyboard movement could be lost on save. | Keep the desktop zoom while adding boxes. Wait until the new box is measured, then focus its label and bring it into view. Zoom in on narrow canvases so the label is readable. Record completed drags and keyboard moves in draft history. |
| Opening the text view could squeeze the whiteboard. Duplicate-link feedback could appear behind Box settings or above the text form. | Give Text view its own layout. Show link validation beside the form that triggered it. |
| Selecting a linked process outside the active department filter left the old process selected. The narrow-screen map hid its handoff lines. | Let users inspect every visible process, including linked results. Keep the full map and its handoff lines in a scrollable region. Add a way to clear filters when there are no results. |
| Action tracker filters and Finance import help could extend past the edge of a narrow screen. | Wrap action filters and long CSV column lists. Keep wide comparison tables inside labelled scroll regions. |
| Some controls had only a subtle focus tint. Some text was too faint, and a few link names diverged from their visible labels. | Restore a visible keyboard outline, improve contrast in the affected views, and align accessible names with the rendered labels. Make wide tables keyboard-scrollable. |
| Process review listed blockers without taking editors to the box, link, or question they needed to fix. | Open the relevant box settings or link details from Review. For missing connections, preselect the affected box in the text view and focus the other endpoint. Keep Review open while editors repair a link. |
| The map toolbar used a generic approval label. An approved map with local edits looked like an approved map with a newer saved draft. | Label approval for AI context. Distinguish local edits from a newer saved draft, show progress while saving or approving, and name the field when a process or box label is too short. |
| An AI proposal showed a replacement map, leaving the editor to work out which boxes, links, and questions it would change. | Compare against the current draft. Show additions, edits, and removals with current and proposed values, keep unresolved questions in view, and offer the full proposed process for inspection. Applying, saving, and approval are separate actions. |
| The canvas opened first on phones, where labels and links were small and several edits required opening the diagram. | Open process maps in Text view at 640 px or below. List steps in flow order with owners, outgoing links, and controls for adding and editing boxes. Keep Canvas available with the same draft and restore its zoom and pan when switching back. |
| Ask Workshape displayed catalog responses in the chat when the AI provider was unavailable, including for questions unrelated to the catalog. | Use the AI provider for chat, even with an empty catalog. Show setup guidance when the provider is missing and keep a failed question available to retry. Keep Apps browsing available through a direct link. |

## Verification

- Reviewed 58 page states at both 1,440 px and 320 px in Chromium. Checked for page overflow at both sizes and ran automated accessibility scans at 320 px.
- Exercised the box chooser with pointer, keyboard, and emulated touch. Checked inserting before and after, renaming, drag and keyboard movement, undo and redo, inline link validation, saving, reopening, and owner approval.
- Submitted a synthetic employee request and approved it as the assigned manager. Verified that unrelated users were denied access to private cases, maps, and administration.
- Repeated the whiteboard, landscape, and employee-to-manager workflows in Firefox. Confirmed the running local Workshape server serves the updated stylesheet.
- Followed review findings to box settings, link conditions, missing connections, and questions in Chromium and a 320 px Firefox view. Checked recovery from an invalid name, saved versus approved state, and member and stale-revision approval rejection.
- Used a synthetic loopback provider to check proposal success, invalid output, and provider failure. Exercised comparison, dismissal, explicit apply, undo and redo, draft saving, and department and revision checks in Chromium and a 320 px Firefox view.
- Tested touch editing in the phone Text view and keyboard navigation at 320 px. Checked edits across both views, zoom restoration, Review links, duplicate-link recovery, draft save and reload, and approval boundaries.
- Checked Finance table scrolling and team views. Verified chat setup without a key and the chat, retry, and trace flows with a synthetic provider. Live AI calls and WebKit remain unverified.
- `npm run check`, `npm test` with 70 passing tests, and `npm run build` passed.

## Follow-up across core workflows

| Finding | Action taken |
| --- | --- |
| Home and Work sent requesters to the general app register. Work offered to start a request when no forms were published. | Link request entry to the published app list. Offer to browse when submission is unavailable, and explain how forms appear in an empty catalog. |
| Work displayed Case status for work types that cannot use it. | Show Case status for all work and cases, and omit it from submissions for the other work types. Keep a tentative status selection if the user switches back before applying filters. |
| Leaving an app or department map editor could discard local changes. | Confirm before following an in-app link out of either editor or reloading a dirty page. Let section links and navigation after a save proceed directly. |
| The AI Evaluations learning controls had accessible names that differed from their visible text. | Begin each accessible name with the visible label, followed by the chat or app draft context. |

- Rechecked 59 page states at 1,440 px and 320 px in Chromium. All 118 checks passed, with zero page overflow and no violations reported by the mobile accessibility scan.
- Verified the original map arrow positions and click targets with a mouse and touch. Checked filter changes, unsaved-draft prompts, and the employee-to-manager request flow in Chromium and Firefox. Checked that unrelated profiles could not open private cases or the app editor.
- Verified the published app entry points with a populated and an empty request catalog. Confirmed the owner could still find an unpublished draft from the empty state.
- `npm run check`, `npm test` with 82 passing tests, and `npm run build` passed.

## Case review and department settings

| Finding | Action taken |
| --- | --- |
| An approval note carried over when a reviewer switched to declining or asking for information. | Keep a separate draft note for each action and restore it when the reviewer switches back. |
| On a long case, reviewers and requesters had to pass the full request to reach the action. The reply form showed all the answers before the response box. | Link to the action and case history from the header. Put the written reply first and let the requester expand **Correct submitted answers** when needed. Reopen the section if a submitted correction needs attention. |
| A stale department settings save left the editor with a refresh instruction and unsaved work. | Show the latest saved values in Settings. Let the editor keep their draft changes while taking newer values for untouched fields, or load the saved settings. Require an explicit save against the latest revision. |

- Exercised an employee request through a manager’s questions, a written reply, an answer correction, and approval in Chromium and Firefox. Checked keyboard navigation, history, and denial for an unrelated profile.
- Used two signed-in department settings views to reproduce a stale save in both browsers. Verified both recovery options and checked that a non-admin could not open the editor.
- Rechecked 59 page states at desktop and mobile widths. All 118 checks passed, including the automated mobile accessibility scan. The map arrows passed a separate pointer and touch check at their original positions.
- `npm run check`, `npm test` with 82 passing tests, and `npm run build` passed.

## Department library and team tools

| Finding | Action taken |
| --- | --- |
| Completing an action removed it from Open without a way to jump back to its history. | Add a **View action** link to save confirmations. Open linked actions from Work or the confirmation in their current status. |
| Applying document filters closed the open record, and switching between Review and Registry reset the list. Saving registry metadata cleared a comment draft. | Keep the document open when applying or clearing filters. Preserve search and compatible status filters between Review and Registry. Keep the comment draft while saving metadata on the same version. |
| The registry's CSV downloaded records outside the filtered list. | Apply the same search and status rules to the export. Keep the export scoped to registry metadata and the caller's department access. |

- Checked the department search return path, document uploads and filtering, version approval, archiving, draft comments, and CSV contents in Chromium and Firefox.
- Assigned a synthetic action, opened it from Work, completed it with evidence, reopened it from the saved link, and checked access as a member and an unrelated profile.
- All 118 desktop and mobile screen checks passed, including the automated mobile accessibility scan. `npm run check`, `npm test` with 82 passing tests, and `npm run build` passed.

## Finance periods and review

| Finding | Action taken |
| --- | --- |
| Finance tool links reset the reporting month. The comparison period form lost the department search, and comparison links left the table below the fold. | Use one reporting period across Finance. Preserve the selected plan and the department return context when changing months, and jump from a plan to its comparison. Fit all five tool links on narrow screens. |
| Spend requests and variance explanations mixed months. Reviewers could submit an approval with the default decision already selected. | Show spend and variance records for the reporting month and use that month for new entries. Require reviewers to choose a decision. Link signed periods from month-end review and show the sign-off in the selected month. |
| A forecast approved after sign-off could appear in a month that had no forecast at sign-off. Missing plan data could look like a zero budget. | Use the plan references recorded at sign-off. Display missing whole-period plan data with dashes and keep later forecasts in open-month comparisons. |

- Used synthetic Finance departments in Chromium and Firefox to check rejected CSV recovery, budget review, month-scoped spend and variances, explicit spend approval, journal matching, and sign-off. Confirmed that a later forecast appears in the open month and that an unrelated profile is denied access.
- All 118 desktop and mobile screen checks passed, including the automated mobile accessibility scan. `npm run check`, `npm test` with 83 passing tests, and `npm run build` passed.

## Agent proposals and source evidence

| Finding | Action taken |
| --- | --- |
| Revising a returned proposal opened a blank form for one obligation, even when the proposal had several. | Open the full proposal with its review feedback and original source. Save the edits as a new proposal for review and close the feedback for that revision. |
| Saved obligations offered a download, and moving from a proposal to evidence made returning to the same item difficult. | Open the source in Workshape with the exact quote highlighted. Return keyboard focus to the proposal or record that opened the evidence. Keep the original download available. |

- Checked upload, multi-obligation revision, quote matching and validation, approval, record evidence, and department access in Chromium and Firefox.
- A synthetic provider returned a proposal with a trace. A simulated provider outage preserved the uploaded source and manual entry.
- All 118 desktop and mobile screen checks passed, including the automated mobile accessibility scan. `npm run check`, `npm test` with 84 passing tests, and `npm run build` passed.

## Workspace Tables

| Finding | Action taken |
| --- | --- |
| Long values were clipped in the grid, and canceling a cell edit lost keyboard focus. | Open full values and multiline edits from the row number or an editable cell. Return focus to the opener on close. |
| The grid gave no total and lost its view on reload. | Show matching row totals, page position, and a choice of 25, 50, or 100 rows. Carry the view in the address so browser history and reload restore it. |
| An edit based on an older row could only recover by reloading the table. | Load the latest permitted row in the inspector, keeping the typed draft visible. Require another save against the new row revision. |

- Used a synthetic dbt table spanning several pages to check sorting, search totals, page sizes, browser Back and reload, full and multiline values, and keyboard focus in mobile Chromium and desktop Firefox.
- Checked stale-edit recovery with two owner sessions. Verified that employees saw only their own row, masked text stayed out of results and counts, and a profile without table access was denied.
- All 118 desktop and mobile screen checks passed, including the automated mobile accessibility scan. `npm run check`, `npm test` with 84 passing tests, and `npm run build` passed.

### Tables interaction follow-up

| Finding | Action taken |
| --- | --- |
| Phone users still had to scroll sideways to identify a row. | Default to a tappable list that shows readable fields. Keep Table available and remember the chosen layout in the address. |
| Search took an extra submission, and paging controls sat beyond the results. | Update results after typing pauses. Move page controls above the results and provide sorting in List view. |
| Reviewing adjacent records meant closing and reopening the inspector each time. | Browse the current page with Previous row and Next row. Keep in-progress edits in place and return keyboard focus to the row on close. |
| Saving while another local table request was active could fail on a DuckDB file lock. | Wait briefly for the file before starting the operation. Apply the existing row revision check when saving. |

- Verified mobile List, desktop Table, layout persistence, live search, list sorting, and row navigation with keyboard focus in Chromium and Firefox. Checked masked columns and row access in both layouts.
- Repeated the browser flows with overlapping reads and saves, and added a regression check for a read waiting on a local writer. All 118 screen checks and 84 automated tests passed, along with type checking and the production build.

### Spreadsheet interaction

| Finding | Action taken |
| --- | --- |
| Clicking an editable cell opened a row drawer, and clipped values were hard to inspect. | Use a numbered grid with lettered columns and a cell value bar. Click a cell to select it, move with the arrow keys, and edit writable cells from the grid. Open a row number for record details. |
| Descriptions were visible to table readers, but chat had no dedicated table context. | Add Ask about this table. Use saved table and unmasked column descriptions to explain the table, with access checked on every turn. Link owners to Table configuration. |

- Checked spreadsheet selection, keyboard editing, multiline values, stale edits, row inspection, and masking in desktop Firefox and 320-pixel Chromium. Both passed automated accessibility checks for the selected grid.
- Verified the metadata request, access denial, and error recovery with a synthetic provider. The configured live provider also explained the synthetic fixture. Type checking, all 85 tests, and the production build passed.

### Tables visual review

| Finding | Action taken |
| --- | --- |
| Search, layout, row count, page size, and paging took separate strips above the data. | Group the controls around one sheet. Give the selected table the main heading and put configuration and permissions under Table settings. |
| The value bar consumed nearly two row heights even before selecting a cell. | Use a compact preview. Expand long values or enter edit mode when more room is needed. |
| Large phone cards and stacked controls pushed the first record below most of the screen. | Use divided rows and put the layout switch, search, and sorting together where space permits. |

- Before and after screenshots used the same 124-row synthetic fixture. The grid begins 225 pixels higher at 1440 × 900, and the list begins 283 pixels higher at 390 × 844.
- Checked search, sort, paging, row size, editing, conflict recovery, keyboard use, and table access in desktop Firefox and 320-pixel Chromium. Type checking, all 85 tests, and the production build passed.

### Editing cells in place

| Finding | Action taken |
| --- | --- |
| Starting an edit moved focus away from the selected row to the value bar. | Put the editor inside the selected cell, expand the row for multiline text, and keep Save and Cancel in the toolbar. |
| Committing an edit interrupted keyboard navigation. | Save and move down with Enter or across with Tab and Shift+Tab. Give focus to the destination after the refreshed grid is ready. |
| A conflict could leave keyboard focus behind when the review action changed. | Move focus to Review latest when a conflict occurs. Show the saved value beside the edit controls and return focus to the preserved draft after review. |

- Checked timed focus after saving, conflict review, multiline drafts, and permission boundaries in desktop Firefox and 320-pixel Chromium. The phone check confirmed the full editor stayed inside the visible grid. Both layouts passed the automated accessibility scan.

### Spreadsheet as the only table view

- Open the same editable grid on desktop and mobile, including from older links that selected List view. The row-number control still opens the full record, and each cell’s editability follows the saved table policy.

- Verified desktop and phone editing, an older List URL, keyboard focus after saving, and server-side rejection of edits to a masked column or another employee’s row.

### Department rename from chat

- A department admin can open Settings with the proposed name filled in and save it against the current department revision. A synthetic provider test verified the draft and blocked an unsupported rename for a department member. Live chat completed the requested rename.

## Chat and AI settings follow-up

| Finding | Action taken |
| --- | --- |
| A single click on New chat cleared the conversation and unsent message. | Confirm before clearing either. Escape or **Keep chat** preserves both and returns focus to **New chat**. |
| After a failed suggested answer, the composer could hold a different unsent message. The error offered no direct way to retry the failed turn. | Add **Retry answer** and **Retry message** for temporary errors. Replay the original turn and preserve separate composer text, including edits made after the failure. |
| Rating a reply required expanding a form, and the AI assessment reason took space in the transcript. | Put thumbs up and down beside the reply. Show the reason picker when a user chooses thumbs down and Jev’s explanation when they open its stars. |
| The coaching total treated open decisions as settled. A longer draft could leave the first line out of view. | Count provided and inapplicable details as settled and label open decisions. Expand the composer within a viewport limit. |
| Evaluations presented model instructions beside the focus summary, and an expanded Jev form stretched the adjacent provider card. | Put the exact instruction in a disclosure and let Administration cards keep their own height. |

Rechecked 37 localhost page states with fictional records in Chromium at 320, 780, and 1,440 pixels across employee, manager, and function-owner profiles. The pages fit their viewports, and the function owner received the expected denial when opening another participant’s case. Exercised clarification, app-link scoring, rating, retry, prompt rewriting, and keyboard recovery in chat. The scoring and rewrite interactions used a local fixture. A live OpenAI coaching check identified the open reviewer decision.

Automated accessibility checks reported no violations on mobile Home, the chat composer, Evaluations, and Administration. Type checks, all 114 tests, and the production build passed.
