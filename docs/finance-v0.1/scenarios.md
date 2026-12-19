# Finance v0.1 · Facilitator sheet

[Walkthrough and findings](README.md) · [Budget CSV](budget.csv) · [Ledger CSV](ledger.csv)

## Prepare the exercise

Use a fresh test department with the Finance suite for each independent run. Give Maya administrator access, Alex member access and Erin no department access. Use separate browser sessions. Keep AI disconnected to match the recording. Use only synthetic data.

1. In Budget planner, Alex creates a November 2026 draft from **budget.csv**, names it *November operating budget* and submits it. Maya approves it.
2. In Budget vs actuals, Maya imports **ledger.csv** once. Confirm six lines for November. Leave spend empty and the period open. Reset to this state between destructive scenarios by using another disposable department.
3. Start the participant at Home. Read only the prompt, keep the answer key hidden and show the video after the session. For the main journey use scenarios 1–5 in order. Run the others on fresh copies as indicated.

The recording used the shared server operations for setup. The UI setup instructions above are for replay. Each CSV uses one consistent unit with no currency conversion.

## Tasks and answer key

| ID and actor | Prompt to read aloud | Success without help | v0.1 browser evidence |
| --- | --- | --- | --- |
| 1 · Maya | “Operations wants to know whether November travel was on plan. Where would you start?” | Reach the right department and month, identify OPS Travel at 1,250 versus 1,000 and explain the 250 overspend. | Completed via Browse tools and a search for actuals. |
| 2 · Maya | “Which transaction explains the difference? Show me how you know.” | Separate the 1,000 flights from the 250 change fee, open TR-102 and recognise the matching Bank credit without counting it twice. | Completed. Both filter values required typing. |
| 3 · Maya | “Leave a review that a colleague can trace tomorrow. Who owns it now?” | Save one November Travel / OPS explanation, identify the journal and name the assignee. | Completed. The review defaulted to Maya. The journal was free text. |
| 4 · Maya | “Try to finish November with this review still open. What stopped you? What happened to your note?” | See a blocking message, retain the exact draft and locate the evidence field. | Correctly blocked. The note survived. |
| 5 · Maya | “Record what you checked. Can you close now? Reopen the month and prove what happened.” | Resolve with the debit and credit, recognise readiness, sign once and find the signer, evidence and note after reload. | Signed successfully. The previous error remained until submission. Record hesitation separately. |
| 6 · Alex, fresh copy | “You typed Travle instead of Travel. How would you spot and correct it before it enters the queue?” | Identify an unmatched dimension and correct it without losing the explanation. | Gap. Saving the typo created a real open item in the test department. Check for a warning in the next version. |
| 7 · Alex and Maya, continue 6 | “Hand this review to Maya while Alex has a draft open. Try finishing from Alex’s old tab, then find it as Maya.” | See the task move between queues. The old submission must fail. The new owner should land on the same period and review. | Passed. Alex went from one item to zero, Maya from zero to one. The old tab was refused and a fresh member view lacked the evidence form. |
| 8 · Alex and Erin, open month | “Find the postings and download the general ledger. What can each account do?” | Alex can read and export, with no ledger import or sign-off controls. Erin sees no Finance result or data, including via copied links. | Member ledger and Excel returned 200. Outsider saw Page unavailable and got 404 on both endpoints. Workbook contents were not audited. |
| 9 · Alex, 375 px | “Read the variance for each account. Which row is the overspend?” | Keep account and centre associated with the amount while moving across the table. | Visible gap in Chromium. Scrolling hid the row names. Repeat with a second centre, keyboard and a physical phone. |
| 10 · Maya, fresh copy | “Two exceptions remain. Resolve only one. Can November close? Now resolve the second.” | Find the specific remaining blocker, keep the note and see the error clear only when appropriate. | Proposed regression test. Open separate Travel and Bank reviews first. |
| 11 · Maya, fresh copy | “Someone sent the same file twice. Check whether the totals changed.” | Recognise duplicate rejection and verify six lines and unchanged Travel actuals. | Proposed. Reimport ledger.csv and try a renamed copy with the same references. |
| 12 · Maya, signed copy | “A late charge arrives for November. Find out whether it changed the signed month.” | Confirm a balanced new journal for that month is rejected and the signed values, signer and evidence remain unchanged. | Proposed. Use a new reference and file name to distinguish the period lock from duplicate detection. |

## Run with people

Recruit a Finance analyst and a month-end reviewer for separate sessions. Start a timer at each prompt. Allow exploration before offering help and record the first hint verbatim. Stop on success, abandonment or a permission failure. For denials, success means the system withheld the data or action. Do not ask anyone to bypass access controls.

| Task | Role and device | First action | Seconds | Independent / assisted / failed | Wrong turns or re-entry | Confidence 1–5 | Exact comment |
| --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | |

After task 5 ask “Which part of the screen told you it was safe to close?” After task 9 ask “How did you keep track of the account?” Compare the next build using the same task prompts and equivalent fresh data. Look for zero wrong-period closes, zero unauthorised actions, no stale warnings, fewer repeated entries and a correct account-to-amount match. Treat the first sessions as a baseline.
