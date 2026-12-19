# Browser release checks

Use Node 24 or later. Install dependencies and the Chromium test browser once:

```sh
npm ci
npx playwright install chromium
```

On Linux CI hosts, install browser system dependencies with `npx playwright install --with-deps chromium`.

Run the full release check:

```sh
npm run test:release
```

This checks types and tool manifests, runs the server tests, builds production, then runs the Chromium journeys. For just the production browser suite, use `npm run test:browser`. Filters pass through to Playwright, for example `npm run test:browser -- recruitment.spec.ts`.

The runner creates a fresh temporary SQLite database, starts a production server on a randomly allocated loopback port, and deletes the database on exit. It overrides `WORKSHAPE_DB` even when one is already configured. It does not reuse a running server. Live provider keys and development impersonation are disabled. The map chat test enables the UI with a temporary fixture credential and intercepts suggestion requests in the browser. The suite makes no live AI or payment calls. These checks record a synthetic payroll payment, not a bank transfer. The build uses the normal `.next` directory, so avoid running this alongside a development server in the same checkout.

Fixtures create fictional accounts, departments, memberships and template installations through shared server operations. Record creation and transitions use the rendered UI with real password sign-ins and separate browser contexts. Every test creates independent prerequisites; the suite runs one worker to keep SQLite mutations sequential. Permission revocations deliberately use shared administrative operations while the affected user remains signed in.

| Journey | Coverage |
| --- | --- |
| Account menu | Signed-in identity and role, keyboard dismissal, and absence of development impersonation in production |
| Sidebar shortcuts | Catalog pins, drag and arrow ordering, account isolation, membership revocation, phone dismissal and restore defaults |
| Navigation | Sidebar preference, keyboard search, queue filters, template review permissions and phone layout |
| Service requests | Install a department form, select responders, publish, report an incident on a phone without a manager, deny nonparticipants, start work, clarify and resolve, then route a routine request to a backup |
| Refresh | First paint with delayed client scripts, saved sidebar and form preferences, restored assistant, process files and phone layouts |
| Processes | Multi-turn map chat, quoted answers, failure recovery, preview and apply, chat handoff with AI offline, account change detection, form-to-step navigation, permission-filtered return links, mobile step focus, outline creation, step focus and editing, keyboard link editing, parallel decision paths, link removal and undo, keyboard save, Markdown export and reimport, phone layout, department approval, stale downloads and outsider denial |
| Organisation chart | Directory person, reporting manager, archive/restore, ordinary reader and hidden account emails |
| Onboarding | HR creates default checklist, assignee opens the queue from Home and completes through Work, outsider denied, membership revoked and restored |
| HRIS | Template installation, denied direct access, regional policy tables, employment and liability, mobile leave request across NSW Labour Day, manager approval, monthly statement, account mapping, AUD payroll and settlement journals, ledger lookup and reversal, Japanese service schedule approval and employee-visible leave credit |
| Payroll | HR draft, Finance return, HR correction, approval, wrong payment total rejected with input preserved, recording and queue completion |
| Recruitment | Published vacancy, anonymous application, CSV import, PDF and Word CV extraction, original CV download, recorded manager feedback, stage gate and revoked recruiter access |
| Finance | Reporting classifications, trial balance, financial statements, Excel and PDF downloads, payroll clearing and reversal, TSV budget and balanced journal, duplicate journal rejection, XLSX forecast, approval roles, spend approval and reconciliation, variance evidence and month-end blocker |
| Document registry and review | Upload, comment, two reviewed versions, archive/restore, owner confirmation, original download bytes and outsider download denial |
| Skills | Search and category filters, keyboard focus, phone layout, simulated provider failure and retry, quote review, preserving manual edits, both document tools, contract source restrictions and API authentication, origin and membership checks |
| Project management | Install, assign business and tech work, deny an outsider, record a blocker from Work on a phone, filter milestones, finish tasks and close the project. |
| Action tracker | Assign, complete with evidence, reopen and return to Work |
| Decision log and Risk register | Install both templates, recover a manual draft when AI becomes unavailable, record and supersede a decision, check history and outsider denial, search overdue risks on a phone, correct a review date and resolve a risk |
| Service desk, Asset register and Supplier directory | Add each tool from Templates. Check outsider denial, issue and return an asset, search on a phone, correct an invalid supplier review without losing the note, submit an incident and open it from the responder’s desk. Check participant privacy and return to the desk after starting work. |
| Resource bookings | Install the tool, add a resource, book on a phone, reject an overlap without losing input, cancel and reuse the time. |
| Stock control | Check outsider denial, correct excessive usage, reach the reorder level and reconcile a stocktake with movement history. |
| Knowledge base | Keep drafts private, publish and replace an article, search the live text on a phone, check version history and archive the article. |

Failures retain screenshots and traces under `test-results/`; the HTML report is in `playwright-report/`. Both directories are ignored by Git and contain only these synthetic test records. Inspect with `npx playwright show-report`. CI should retain these directories as artifacts when the command fails. Traces include the fictional passwords and submitted form data; do not run these tests against a real workspace.

This is a Chromium regression gate for the implemented tool journeys, not exhaustive browser, responsive, accessibility or live-provider coverage. Server tests retain the deeper state, idempotency, stale-update and permission matrix checks. Live AI output and trace evaluations remain separate: see [tool verification](tool-verification.md).
