# Built-in tool verification

## Saved workflow checks

On 19 December 2026, the [workflow check](../scripts/workflow-check.ts) exercised three connected journeys using four fictional development profiles and a separate SQLite database. The script used the same server operations as the app and simulated staff decisions and the passage of time. A second process reopened the database. The saved run also passed a browser check of nine views across Manager, Employee, HR reviewer and Admin.

| Journey | Verified result |
| --- | --- |
| Starter pickup | The registry saved the reference and review date. An approved file supplied a procedure worksheet. An administrator saved the reviewed sections as a private Knowledge base draft and published it separately. HR completed a nine-task plan with Operations. The pickup request was resolved, one training room booking remained and the employee held laptop LT-042. |
| Failed adapter | The employee reported an incident and completed a replacement test in Action tracker. One stock withdrawal left two adapters at the reorder threshold. Both service cases retained submission, start and resolution events. A non-participating owner could not read either case. |
| Replenishment | The supplier and item code informed a spend request. Finance matched the approved 300 against journal J1 with a budget of 500. The team recorded ten adapters received, bringing the balance to twelve. A variance of −200 was investigated and resolved before sign-off. |

Retries produced one article and one incident. The checks rejected an overlapping booking, a stale case decision, repeated stock usage and premature sign-off. SQLite integrity and foreign keys passed. After the browser pass, a backup restored into a separate directory passed the same verification. All 213 rows across 106 application tables matched the saved workspace at backup time. The sample held no provider settings. No order, payment or message was sent.

All four final live tasks used `gpt-4.1-mini` and passed the sample checks. They covered registry metadata, the procedure, an on-site checklist and ledger analysis. A first procedure draft added an HR acknowledgement requirement to a step that only asked staff to confirm collection with HR. Its quotes were genuine. Procedure v2 now tells the model to preserve the direction of communication and avoid adding approvals. The rerun kept the documented step. Review interpretations even when the quotes match. A separate run with credentials disabled recorded four failed AI activities and completed the same journeys with manual inputs.

**Follow-up run with reviewed drafts.** The [workflow check](../scripts/workflow-check.ts) now saves private drafts from an assigned incident and a low-stock item. The script simulates reviewing and confirming them. Both a live run with four successful AI tasks and a credentials-disabled run verified that nothing appeared in Action tracker or Finance before confirmation. Repeating each confirmation created one linked record in total. The live run completed eight onboarding tasks. AI-generated checklist length can vary.

The [server checks](../tests/tool-operations.test.ts) cover current assignment, department and tool access, invalidated reviews, duplicate confirmations, draft privacy and the pending spend status. Creating an action grants no case access. Submitting a purchase request leaves the stock balance unchanged. The script still simulates choosing the supplier, testing the replacement, approving spend and recording delivery. Neither handoff sends source data to AI.

The follow-up passed type checking, 206 server tests, a production build and all 28 Chromium tests. The [incident](../tests/browser/operations.spec.ts) and [stock](../tests/browser/workplace.spec.ts) browser checks reopened private drafts on narrow screens and followed the saved links. A separate pass checked eleven views across four profiles on the live sample. From **Manager → Service desk → Resolved or closed**, open the incident and follow **View latest action**. From **Employee → Stock control**, follow **View latest spend request**. A restored copy passed the workflow checks and matched the backup’s 208 rows across 107 application tables.

### Reopen or repeat a run

From the project root with Node 24 or later, run `npm run ai:workflows` for a fresh workspace with provider usage, or `npm run ai:workflows -- --offline` to exercise recovery. Replace `run-XXXXXX` below with the printed directory name.

```sh
npm run ai:workflows -- --verify data/workflows/run-XXXXXX
WORKSHAPE_DB=data/workflows/run-XXXXXX/workshape.sqlite npm run dev -- --port 3100
```

The verification command makes no provider calls. It checks the expected sample state and rewrites the local `report.md`. Run it before editing the sample. Live runs that fall back to manual inputs exit unsuccessfully after saving the results. The offline run expects those failures. Keep the database and `run.json` together. The test profiles are available only through the local development launcher.

Open [local sign-in](http://127.0.0.1:3100/login). Use **Manager → Tools → Knowledge base** to trace a procedure to its file. Use **Employee → Tools → Service desk → Resolved or closed** to read the tickets, **HR reviewer → Tools → Onboarding and offboarding** for completion and **Admin → Tools → Month-end review** for the signed period.

Type checking, 204 server tests, a production build and all 28 Chromium tests passed. The [worksheet browser test](../tests/browser/skills.spec.ts) covers keyboard access, a narrow screen, saving and reopening a draft, publishing and source visibility. The [operation tests](../tests/tool-workplace.test.ts) also cover denied saves, source changes, retries and tool removal.

## Earlier tool checks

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

The payment test recorded an invented external-payment reference in Daywide. It did not initiate a bank transfer. Recruitment did not send candidate emails or make an automatic hiring decision. Directory archiving did not create or remove an account.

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

Resource bookings, Stock control and Knowledge base passed type checking, 203 server tests, the production build and 27 Chromium tests. The [browser checks](../tests/browser/workplace.spec.ts) cover installation, booking conflicts and cancellation, stocktakes, article publication and mobile layouts. The [server tests](../tests/tool-workplace.test.ts) cover role changes, department boundaries, clock changes in Sydney, retained records after reinstallation, stock balances and visibility of drafts and earlier versions.

The Service desk, Asset register and Supplier directory update passed type checking, 198 server tests, the production build and all 24 Chromium tests. The [department tools test](../tests/browser/operations.spec.ts) installs all three from Templates. It checks asset custody and returns, supplier review validation, and private case handling on a phone-sized screen. The [server tests](../tests/tool-operations.test.ts) also cover cross-department isolation, revoked access, stale changes, retained history and paused intake.

```sh
npm run check
npm run test:tools
npm test
npm run build
npm run ai:tools
```

On 13 December, `test:tools` ran 35 synthetic tool, installation, permission, work-queue and mocked AI regressions. These are shared-operation tests; the command does not automate the browser journeys above. The full application suite passed all 176 tests, and typechecking and the production build passed.

`npm run test:browser` includes all twenty-three tools and the account menu, using real sign-ins and an isolated temporary database. It covers the main handoffs, CSV/TSV/XLSX/PDF/Word inputs, recoverable errors, denied reads/downloads, role revocation and production impersonation restrictions. `npm run test:release` runs types, all server tests, the production build and those journeys together. Failures retain browser traces and screenshots. See [browser release checks](browser-tests.md) for the exact coverage and limits; this does not replace the separate live AI evaluations below.

The full release command passed on 13 December 2026: typechecking, 176 server tests, production build, and all seven browser journeys. The browser portion took 18.9 seconds. Live provider calls were disabled for this gate.

The local role-picker follow-up on 14 December 2026 passed typechecking, 177 server tests, production build, and all eight browser journeys. The new account check confirms that production omits impersonation controls and that the account menu reports the signed-in identity and dismisses by keyboard. A separate development browser pass signed in through the profile dropdown, switched between Manager, Employee, HR reviewer and Admin without signing out, and checked the avatar/menu at desktop and narrow widths. Development profiles retain their existing role permissions and do not receive department or tool memberships automatically.

`ai:tools` uses the configured provider and model routes, then runs in a separate in-memory process. Fixture accounts and traces do not enter the operator's workspace. The default run incurs seven provider requests when no fallback is needed and prints only result metadata. Use `npm run ai:tools -- --hris` for a fictional annual leave and employer contribution excerpt, `npm run ai:tools -- --registers` for the decision and risk checks, `npm run ai:tools -- --library` for three shared skills, or `npm run ai:tools -- --help` for scope. A missing provider, rejected output, failed expectation or automatic record save causes failure.

On 19 December 2026, the two new skills passed a live check with `gpt-4.1-mini`. Both read the same fictional depot update. Decision extraction (`extract-decisions-v1`) returned the agreed opening and its date. Risk extraction (`extract-risks-v1`) returned the shipment risk and its review date. Each produced one matching quote and successful trace stages. Neither saved an entry. This checks one mixed example per skill.

The focused Chromium test covered both template installations, manual recovery when the AI provider became unavailable, access denial, decision history, the overdue risk filter on a phone, review date correction and resolution. Type checking, 189 server tests and the production build passed.

The shared skills check on 19 December 2026 used `gpt-4.1-mini` on three fictional inputs. The summary preserved a fleet count, the invoice comparison included both unit prices, and the department handoff included acknowledgement of receipt. All three passed the quote and trace checks. Mocked responses exercise the source rules, versioning and prompt selection for all 33 worksheets. Live checks cover only those three examples. They do not establish accuracy for other inputs or for the remaining skills.

The shared library passed type checking, 191 server tests, the production build and all 22 Chromium tests on 19 December 2026. The new browser tests cover worksheet selection, keyboard use, narrow screens, failure and retry with simulated provider responses, source access and manual drafts in both document tools and the contract agent.

The original four live checks passed with `gpt-4.1-mini`:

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
