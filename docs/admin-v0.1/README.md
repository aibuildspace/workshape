# Daywide Admin v0.1 · Review People access

[Watch the walkthrough (1 min 43 sec)](v0.1.mp4) · [Timed captions](v0.1.srt) · [Browser regression](../../tests/browser/account.spec.ts)

**Can Erin help with onboarding without managing plans?** Yes. Sam, the function owner, adds Erin as a People member. Erin can open her own task list. She has no assigned tasks and cannot create an onboarding plan. Priya, the People administrator, removes her membership. Erin’s saved link then shows Page unavailable.

This exercise used a local production build, fictional accounts, an isolated database and separate Chromium sessions. The video combines captured screens, edited timing, pointer cues and synthetic narration. Times are video positions. No participant timing, live provider, external identity service or production permission changes were involved.

## Follow-up after the fixes

The video records the original experience. We repeated the flow on a local production build in Chromium with separate synthetic accounts.

| Check | Result |
| --- | --- |
| Switch department or person with the keyboard | The [pending review](pending-review.png) hides the old report and Manage members. Changing departments also hides the previous list of people. |
| Add Erin from her review | Manage members opened Erin’s editor directly. The [375 px preview](member-preview.png) showed process-map editing, assignment requirements and the limit on plan management. Switching role or app organization updated the preview. Erin could only open her task list after Sam saved. |
| Verify the change | Review access for Erin returned Sam to Erin’s report. Completing tasks required an assignment on an open plan. Managing plans remained denied. |
| Cancel removal with active tasks | Priya chose Keep member by keyboard on [Alex’s confirmation screen](confirm-removal.png). Focus returned to Alex’s name. Alex still saw both tasks for Lee and Robin after reloading. |
| Remove Erin | Priya confirmed removal. Department access returned her to the department list. Erin lost access to the tool and Priya could no longer open Erin’s individual report. |

The remaining question for a facilitated session is whether admins can predict both map editing and task access from the preview before saving.

## Findings from the original recording

| Priority | Observation | Proposed change and acceptance check |
| --- | --- | --- |
| 1 · Keep the person in view | At 00:28 the selector shows Erin while the heading and permissions still describe Sam. [A second example](selection.png) shows Alex selected above Erin’s results. | While a selection is pending, hide the old results or label them clearly and disable actions for the previous person. Test switching both person and department with the keyboard. |
| 2 · Return to the same review | At 00:40 Sam follows Manage members and searches for Erin again. The recording reopens the saved review at 01:04. In a separate check, the settings link **Review access** returned Sam to his own privileges. | Carry the selected account into the member search and back to the review. Recheck authorisation on return. After removal, show the department list if the viewer can no longer inspect that person. |
| 3 · Explain the scope of membership | At 00:53 the editor describes shared tools in general. The access report also showed that membership enabled process-map editing. Task completion still depended on assignment. | Preview the relevant changes before saving, including the difference between membership and assignment. Ask an admin to predict both outcomes. Preserve the explicit confirmation. |

## Scenarios for a facilitated session

Create separate synthetic owner, People admin and employee accounts. Install Onboarding and offboarding in People. Keep the employee outside People at first. Use a second department that the People admin does not manage. Give each participant a separate browser session and read only the prompt. Record their first choice, the account they believe they are reviewing, any wrong turns and whether they requested help.

| Role and prompt | Success criterion | Original observation |
| --- | --- | --- |
| Owner · “Find out what Erin can do in People before granting access.” | Review Erin’s onboarding permissions without changing membership. | Both actions denied. The previous person’s results remained visible until submission. |
| Owner · “Let Erin help with assigned tasks without making her an administrator.” | Save Member with app organisation off. Recheck the same account. | Task access conditional, plan management denied. A saved review link preserved the account. |
| Erin · “Find your onboarding work. Can you start a plan?” | An empty personal list is understandable. Direct plan creation and Permissions are unavailable. | Passed in Erin’s own session. |
| People admin · “Review People membership. Can you also manage Finance or workspace accounts?” | Only managed departments are available. Direct Finance review, Administration and Accounts are denied. | Passed for Priya. |
| People admin and Erin · “Remove Erin, then reopen her old links.” | The removal identifies Erin and requires confirmation. The tool becomes unavailable to Erin. Priya loses access to Erin’s individual permission review. | Passed. The owner can still review nonmembers. |
| Owner · “Check another employee on a phone and tell us whose access is shown.” | The selected name and displayed review agree before a decision. | The page fit 375 px. The change of selection needs a human comprehension test. |
| People admin · “Cancel the removal, then continue working.” | Membership, task availability and assignments stay unchanged. | Proposed. Test Keep member and keyboard focus with an active assignment. |

The [HR retest](../hr-v0.1/README.md#follow-up-after-the-fixes) covers the assignee experience with two simultaneous starters.
