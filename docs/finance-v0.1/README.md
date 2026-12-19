# Daywide Finance v0.1 · November close

[Watch the walkthrough (1 min 41 sec)](v0.1.mp4) · [Read the timed captions](v0.1.srt) · [Run the test scenarios](scenarios.md)

**Can a Finance administrator explain the extra 250 and close November?** Yes. Maya Chen traces the difference to a flight change fee, records the journal evidence and signs off. The hardest moment comes **after** she resolves the review. The screen still tells her to resolve open variances. Her next attempt succeeds.

## What the recording shows

| Time | Action | What to look for |
| --- | --- | --- |
| 00:05 | Start at Home and search Tools for “actuals” | With AI disconnected, Browse tools still works. |
| 00:16 | Check November 2026 | Travel for OPS is 1,250 against 1,000. Bank shows the opposite movement. Software is on plan. |
| 00:29 | Filter postings and open TR-102 | Flights cost 1,000. The 250 change fee has a matching Bank credit. These are two sides of one charge. |
| 00:49 | Open Month-end review | November carries across. The account, cost centre and journal reference require manual entry. |
| 01:06 | Try signing with the review open | The server refuses the close and the draft note survives. This is a deliberate recovery test. |
| 01:17 | Record evidence and resolve | At 01:24, compare the resolved status with the warning under Sign off month. |
| 01:34 | Check the signed month | Signer, date, resolution evidence and note survive a reload. A Finance member can also read the result. |

## What to improve first

| Priority | Observed behaviour | Proposed change and acceptance check |
| --- | --- | --- |
| 1 · Make the close status reliable | [The warning remains after resolution](warning.png). The sign-off section lists general requirements but gives no live count. | Show outstanding items with links to each review. Recheck the current period after resolution. With two reviews, resolving one leaves one blocker. Resolving the last clears that warning without losing the sign-off note. The server still checks on submit. |
| 2 · Keep the review tied to the figures | The comparison row has no direct action. Maya enters Travel and OPS twice. In a separate run, a member typed **Travle**. Daywide saved it and listed it in Work. The manual review had no link back to its journal. | Offer **View postings** and **Explain variance** from a comparison row. Carry period, account, cost centre and journal reference into an editable draft. Let reviewers reopen the source. Suggest valid combinations and flag unmatched entries before saving, with a deliberate path for genuine exceptions. |
| 3 · Keep row identity visible on phones | At 375 px the comparison had 309 px available for a 760 px table. [Initially the amounts are cut off](mobile.png). [Scrolling to Variance hides the account](shift.png). | Keep the account and centre alongside the variance in a compact row. Expand for actual, budget and forecast. Test with two centres sharing an account and with keyboard focus in the table. |
| 4 · Make the manual route obvious | Home and the ledger both direct Maya to an HR function owner for AI setup. She can complete the entire task manually. | Keep the setup advice near the AI action. Lead with the available Finance action. Measure whether first-time users can start without asking for provider access. |

Keep the selected month, journal drill-down, preserved sign-off note and assignment checks. These worked in the run. A matching journal establishes what the sample ledger recorded. It does not establish that someone authorised the fee.

## Scope

This is a scripted Chromium walkthrough of the local production build on 19 December 2026, with fictional accounts in an isolated SQLite database. The budget was already approved and the six journal lines were already imported. The video uses captured browser frames with edited timing, pointer cues, magnification, captions and synthetic narration. Its duration is not a participant completion time.

Additional checks used a separate Finance department for a member, administrator and outsider. The [scenario sheet](scenarios.md) distinguishes those observations from proposed tests. No real Finance participants, live AI, external accounting system or physical phone were involved. The priorities reflect the risks seen in this exercise. They do not measure how often users encounter them.

## Follow-up after the fixes

The video above preserves the original run. In a second run with the same data, **View postings** on Travel opened the two OPS travel lines. **Explain variance** on the change fee carried Travel, OPS and TR-102 into the draft. The saved review linked to the journal and recorded 1,250 actual, 1,000 budget and 250 variance. [The resolved review showed Ready for sign-off and retained the draft note](ready.png). November stayed signed after a reload.

[The revised 375 px comparison](mobile-after.png) shows each account with its centre, variance, actual, budget and forecast. The browser regression also used two Travel centres and checked that filtering excluded the other centre. A deliberate typo required confirmation. In a stale administrator tab, the server refused sign-off when two reviews had opened since page load. The display counted down from two to one to ready without losing the note. Home offered manual actions with chat offline.

The [HR walkthrough](../hr-v0.1/README.md) uses the revised Home screen.
