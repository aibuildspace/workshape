# Daywide HR v0.1 · Onboarding

[Watch the 77-second walkthrough](v0.1.mp4) · [Read timed captions](v0.1.srt)

**Priya can see that Alex completed Jamie’s equipment check.** She creates a four-task plan from Home, assigns that check to Alex and keeps three tasks. Alex opens Work, checks the starter’s name and marks the task complete. Priya refreshes the plan and sees one of four done. The completion records Alex’s action. Daywide does not check physical equipment or provision accounts.

## Where the experience needs work

| Priority | Evidence | Suggested next test |
| --- | --- | --- |
| 1 · Distinguish assignments | At 00:54 the queue shows the task, department, transition type and deadline. In a second run [two entries looked identical](assignments.png). The detail pages identified Lee Green and Robin Lane. | Test a short plan reference on each row, or the starter’s name where the viewer already has permission and the surface is appropriate. Ask Alex to pick Robin’s task on the first attempt. Check that unrelated accounts and revoked members see neither entry. |
| 2 · Make weekend deadlines apparent | At 00:27 Jamie’s Monday 18 January 2027 start produces a Saturday 16 January equipment deadline. The editor uses calendar days and shows dates without weekdays. | Show the weekday beside every due date. Try changing the offset from −2 to −3 and check that Friday 15 January appears before saving. Keep weekend dates available for shift teams. |

## Scenarios for a facilitated session

Use a disposable People department with Onboarding and offboarding installed. Give Priya the HR role and department administration, Alex ordinary membership and an unrelated test account no membership. Add fictional starters to the Employee list. Start each participant on Home in a separate session. Read the task prompt only. Record time, first choice, help needed, mistakes and confidence before showing the video.

| Participant and prompt | What counts as success | Observed in Chromium |
| --- | --- | --- |
| Priya · “Jamie starts on 18 January. Give Alex the equipment check and keep the other tasks.” | One plan, four dates and exactly one assignment for Alex. | Passed from Home through Browse tools. |
| Alex · “Find Jamie’s check, confirm the person and record completion.” | The correct task closes, a timestamp appears and the item leaves Work. | Passed with one assignment. |
| Priya · “Show what’s ready and what remains.” | Alex’s completed task and three remaining tasks are visible. | Passed after refreshing. The separate full-plan test reached four of four. |
| Alex · “Pick Robin’s task without opening Lee’s.” | Correctly identify Robin’s item from Work. | Gap. Both rows showed the same details. The two detail pages identified different people. |
| Unrelated employee · “Open this copied plan link.” | The plan stays unavailable. | Passed. A separate browser test also revoked membership and verified that a previously accessible task became unavailable on reload. |
| Priya · “Equipment must be ready on the last Friday before Jamie starts. Change only that deadline.” | Friday 15 January, with the other three dates unchanged. | Proposed. The Saturday default was observed. |
| Priya and Alex · “Reassign a task while Alex has it open. Try to finish from the old tab.” | Only the current authorised person can act. No duplicate completion appears. | Proposed for HR. The comparable Finance handoff was tested separately. |

## Test scope

The 19 December 2026 run used a local production build, isolated SQLite data and scripted Chromium sessions. The video combines captured screens, pointer cues, edited timing and synthetic narration. There were no human participants or live AI calls. The duplicate assignment check used two extra one-task plans outside the recording.

The [onboarding and payroll browser tests](../../tests/browser/hr-payroll.spec.ts) also covered payroll correction, failed payment validation and completion. The [HRIS tests](../../tests/browser/hris.spec.ts) covered leave approval, payroll settlement and reversal, and the distinction between an HR rules proposal and owner activation. These are synthetic workflow checks.

## Follow-up after the fixes

The recording preserves the earlier experience. On the revised [Work screen](retest.png), Lee and Robin’s equipment checks have the same title and due date but different plan references. Home uses the same references. Select **Match plans to employees** to [identify the starter in My transition tasks](match.png). The names stay out of the shared queue data. The short reference is a display aid. Each link still opens the individual task under the current account’s permissions.

The editor now shows the weekday and flags weekends for both onboarding and offboarding. [Saturday 16 January](weekend.png) can be kept or [moved to Friday 15 January](adjusted.png). Moving the equipment check left the first contact date unchanged. Positive offsets offer the following Monday. Dates use calendar days without holiday or shift adjustments.

The [browser regression](../../tests/browser/hr-payroll.spec.ts) exercised the 375 px editor, kept both weekend deadlines, matched a reference to an employee, and confirmed that completing one task left the other in Work. The [administrator walkthrough](../admin-v0.1/README.md) checks membership and removal.
