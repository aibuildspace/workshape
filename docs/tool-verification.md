# Built-in tool verification

Tested on 13 December 2026 against a production build, using a separate temporary SQLite workspace and fictional accounts, records and files. The browser pass exercised record changes and handoffs across all twelve built-in tools. Roles used were function owner, HR coordinator, department member, Finance administrator, Recruiter, Hiring manager and an outsider with no department membership.

## Browser results

| Tool | Exercised workflow | Result |
| --- | --- | --- |
| Organisation chart | Created a directory-only person, assigned a reporting manager, archived/restored the person and checked their place in the chart. An ordinary signed-in reader saw the directory without account emails or edit controls. | Passed |
| Onboarding and offboarding | HR assigned all four starter onboarding tasks to a department member. The assignee opened each through Work and completed it; HR then saw 4/4 complete and a completed plan. | Passed; offboarding cancellation remains covered by automated tests |
| Recruitment | Published a role with an assigned Hiring manager; submitted an anonymous application; imported two CSV profiles and separate PDF and Word CVs; sent a CSV and PDF profile for review. The manager returned Advance and Hold; the recruiter then moved the CSV candidate to Interview. | Passed |
| Payroll | HR drafted a batch, Finance returned it with a correction, HR changed the total and resubmitted, and the recorded Finance reviewer approved it. An incorrect payment total was rejected before the correct synthetic payment reference and total were recorded. | Passed |
| Budget vs actuals | Imported a balanced TSV journal with two lines, checked the approved-budget comparison and original source postings, and retried the same journal. The duplicate was rejected. | Passed |
| Budget planner | A department member uploaded a TSV budget with two lines and submitted it. A Finance administrator approved it. | Passed |
| Reforecast | Uploaded an Excel forecast, checked its link to the approved budget, submitted and approved it. | Passed |
| Spend requests | A member requested fictional spend. Finance reviewed the remaining budget, approved it with a reason and matched the exact amount to the imported journal. | Passed |
| Month-end review | Saved a variance investigation, attempted sign-off while it was open, recorded resolution evidence and then signed off the month. The blocker preserved the entered sign-off note. | Passed |
| Action tracker | A member created an assigned action, completed it with evidence, and found it in Completed with both creation and completion history. | Passed |
| Document review | A member uploaded version 1 and commented; an administrator reviewed it. The member uploaded version 2 and compared its extracted text with version 1. An administrator approved version 2. | Passed |
| Document registry | Registered reference, category, owner, review date and description; downloaded the original and metadata CSV; archived/restored the reviewed document; confirmed it current with a new review date. | Passed |

The hiring manager's queue contained only the two assigned profiles. Direct access to the unsent Word profile was denied. The recruiter could not advance a candidate to Interview before completed manager feedback; the entered update remained available after the rejection. Manager recommendations retained the In review stage until the recruiter recorded a decision.

The outsider saw only the shared Organisation chart and Employee list in Tools. Direct reads of a candidate, Payroll batch, Finance ledger, Operations documents, HR plan and Operations actions were all denied. An ordinary directory reader saw the active fictional directory person without account email addresses or directory administration controls.

The payment test recorded an invented external-payment reference in Workshape. It did not initiate a bank transfer. Recruitment did not send candidate emails or make an automatic hiring decision. Directory archiving did not create or remove an account.

## Saved-record and file checks

After the browser journeys, direct database checks confirmed:

- One completed HR plan and four completed tasks.
- One paid Payroll batch with the corrected total of 120,025 AUD cents and exactly one payment-recorded event. Its history retained the original and revised submissions and the return reason.
- Two ledger lines, two approved plan versions, one matched spend request, one resolved variance and one signed period. Duplicate intake did not add another journal.
- One completed action with history.
- One shared document with two versions, its original comment, no active archive marker, and one current-review check setting 20 January 2027 as the next review date.
- One published recruitment role version, five candidates from the public/CSV/CV paths, two retained original CVs, an Interview candidate with completed manager feedback, and an unassigned Word candidate without a review grant.

The downloaded document and manager-downloaded PDF matched their original fixture bytes. The registry CSV included metadata and excluded extracted document content.

## Finding and correction

Finance's file reader and upload UI supported TSV, but the new tool manifests listed only CSV and XLSX. Corrected the Budget vs actuals, Budget planner and Reforecast manifests to include TSV and incremented those definitions to v2. The file controls now derive their accepted extensions from the corresponding manifest rather than a separate hardcoded list. Upload regression checks assert that successfully read fixture formats are advertised. TSV budget and ledger uploads were verified through the production browser.

Payroll's connection form was declared for an HR coordinator even though the shared operation and browser permit configuration only by the function owner. Corrected the adapter, manifest audience and access summary, incremented the Payroll manifest to v2, and tied the declaration to the existing deny/allow regression. The server permission remains unchanged.

No further functional failure was observed in these journeys. This is a defined sample of each tool's workflow, not an exhaustive browser test of every state, file type or role combination. Existing automated tests cover additional denial, stale-update, cancellation, version-pinning, import-validation and uninstall/reinstall cases.

## Repeatable checks

```sh
npm run check
npm run test:tools
npm test
npm run build
npm run ai:tools
```

`test:tools` runs 35 synthetic tool, installation, permission, work-queue and mocked AI regressions. These are shared-operation tests; the command does not automate the browser journeys above. The full application suite passed all 176 tests, and typechecking and the production build passed.

`npm run test:browser` now automates eight Chromium journeys across the twelve tools and account menu, using real sign-ins and an isolated temporary database. It covers the main handoffs, CSV/TSV/XLSX/PDF/Word inputs, recoverable errors, denied reads/downloads, role revocation and production impersonation restrictions. `npm run test:release` runs types, all server tests, the production build and those journeys together. Failures retain browser traces and screenshots. See [browser release checks](browser-tests.md) for the exact coverage and limits; this does not replace the separate live AI evaluations below.

The full release command passed on 13 December 2026: typechecking, 176 server tests, production build, and all seven browser journeys. The browser portion took 18.9 seconds. Live provider calls were disabled for this gate.

The local role-picker follow-up on 14 December 2026 passed typechecking, 177 server tests, production build, and all eight browser journeys. The new account check confirms that production omits impersonation controls and that the account menu reports the signed-in identity and dismisses by keyboard. A separate development browser pass signed in through the profile dropdown, switched between Manager, Employee, HR reviewer and Admin without signing out, and checked the avatar/menu at desktop and narrow widths. Development profiles retain their existing role permissions and do not receive department or tool memberships automatically.

`ai:tools` uses the configured provider and model routes, then runs in a separate in-memory process. Fixture accounts and traces do not enter the operator's workspace. It incurs four provider requests when no fallback is needed and prints only result metadata. Use `npm run ai:tools -- --help` for scope. A missing provider, rejected output, failed expectation or automatic record save causes failure.

All four live checks passed with `gpt-4.1-mini`:

| Skill | Prompt version | Checked |
| --- | --- | --- |
| HR checklist | `lifecycle-checklist-v4` | Valid checklist with 4–8 bounded, distinct tasks |
| Recruitment design | `recruitment-design-v1` | Valid navy/compact presentation with experience first on private profiles |
| Ledger analysis | `finance-analysis-v2` | An answered comparison with verified evidence for the selected fictional account and cost centre |
| Registry metadata | `registry-metadata-v1` | Correct explicit reference and document review date in a structured proposal |

The live checks confirmed successful traces with the expected prompt versions and no automatic plan, candidate, design, variance or document saves. The automated suite separately exercised invalid output, provider failure, missing configuration and access revoked during generation. The isolated browser workspace also left AI unconfigured, allowing manual intake and source-posting review to be exercised. Four successful requests establish these contract outcomes, not general AI quality across arbitrary inputs.

## Trace and flow follow-up

The follow-up retained the four live metadata-only traces in [the evaluation report](evaluations/tool-skills-2026-12-13.jsonl). All four output and trace checks passed, with no missing successful stages or fallback attempts. This run took about 5.1 seconds for HR, 3.8 seconds for Recruitment design, 3.0 seconds for ledger analysis and 1.9 seconds for registry metadata. Provider calls accounted for almost all of that time; these four samples do not establish a latency trend or a prompt-quality score.

The review produced four changes:

- Registry extraction now runs inside a **Read source document** span. A malformed PDF records the read failure without a provider call; authorization is rechecked before sending extracted text to the model. The inspector's failure message describes source preparation rather than an output-schema failure.
- Finance now records **Verify source evidence** separately. Notes must have distinct references to cited rows with a recorded nonzero variance. Unknown, uncited, duplicate or unsupported note references are rejected instead of silently dropped or overwritten. The inspector's **Jump to failure** targets this check and explains that source evidence could not be verified.
- `ai:tools` now reports output checks separately from trace checks, includes safe spans and provider usage, and fails if an expected successful stage is missing. Preserve a run with `npm run --silent ai:tools > /tmp/tool-skill-report.jsonl`. Fixture records remain in memory; prompts, source text, candidate facts and credentials are excluded from the report.
- The recruiter stage field now shows the manager-review requirement before submission and disables advanced transitions until feedback is complete. Screening notes remain editable. The server still checks the recorded review state and stale revision independently.

The focused production browser pass confirmed failure navigation for a synthetic Finance response with an invalid note and a malformed registry PDF. The latter showed no provider request. An unreviewed candidate's Interview, Offer and Hired options were disabled, and a screening note saved at the current stage. A candidate with completed manager feedback retained all stage choices. The shared-operation regressions continue to reject forged or stale transitions and access revoked during generation.
