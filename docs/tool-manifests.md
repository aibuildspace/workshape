# Tool manifests

All twenty-three built-in tools have a versioned `tool.yaml` under [`tools/`](../tools/). These definitions supply catalog entries and object links, installation templates, role descriptions, supported form and view references, imports, skills, workflow references and defaults. Finance defines its six-tool installation bundle in [`finance-suite/bundle.yaml`](../tools/finance-suite/bundle.yaml).

| Installation | Tool manifests | Existing access model |
| --- | --- | --- |
| Organisation chart | [`organisation-chart`](../tools/organisation-chart/tool.yaml) | Signed-in readers; function-owner directory administration |
| Onboarding and offboarding | [`employee-lifecycle`](../tools/employee-lifecycle/tool.yaml) | HR department administrators coordinate; members complete assigned tasks |
| Recruitment | [`recruitment`](../tools/recruitment/tool.yaml) | Explicit Administrator, Recruiter and Hiring manager tool roles |
| [HRIS](hris.md) | [`hris`](../tools/hris/tool.yaml) | Personal records, reporting manager decisions, HR department administration and owner approval of regional rules |
| Payroll | [`payroll-handoff`](../tools/payroll-handoff/tool.yaml) | HR coordinators and the recorded Finance reviewer |
| Finance tools | [`finance-actuals`](../tools/finance-actuals/tool.yaml), [`finance-planner`](../tools/finance-planner/tool.yaml), [`finance-forecast`](../tools/finance-forecast/tool.yaml), [`finance-spend-tool`](../tools/finance-spend-tool/tool.yaml), [`finance-close`](../tools/finance-close/tool.yaml), [`finance-reports`](../tools/finance-reports/tool.yaml) | Current department membership, administration, ownership and assignment checks |
| Project management | [`project-management`](../tools/project-management/tool.yaml) | Department members read and create projects and tasks. Leads and admins manage plans and assignments. Assignees update progress. |
| Action tracker | [`action-tracker`](../tools/action-tracker/tool.yaml) | Department members; current assignee or administrator completes work |
| Decision log | [`decision-log`](../tools/decision-log/tool.yaml) | Members record decisions. Administrators supersede or reinstate them. |
| Risk register | [`risk-register`](../tools/risk-register/tool.yaml) | Members report risks. Administrators review, resolve or reopen them. |
| Service desk | [`service-desk`](../tools/service-desk/tool.yaml) | Members see only their own cases and cases they handle. The assigned incident responder can review a separate action for the same department’s Action tracker. |
| Asset register | [`asset-register`](../tools/asset-register/tool.yaml) | Members read custody history. Administrators manage loans, returns and retirement. |
| Supplier directory | [`supplier-directory`](../tools/supplier-directory/tool.yaml) | Members read contacts and review history. Administrators maintain suppliers and record reviews. |
| Resource bookings | [`resource-bookings`](../tools/resource-bookings/tool.yaml) | Members book resources and cancel their own bookings. Administrators manage resources and can cancel any booking. |
| Stock control | [`stock-control`](../tools/stock-control/tool.yaml) | Members record usage and read history. Low stock can start a spend draft for an accessible Finance team. Administrators receive, reconcile and set reorder levels. |
| Knowledge base | [`knowledge-base`](../tools/knowledge-base/tool.yaml) | Administrators draft, publish and archive articles. Members read current published articles only. |
| Document review | [`document-review`](../tools/document-review/tool.yaml) | Department members read/comment; administrators review |
| Document registry | [`document-registry`](../tools/document-registry/tool.yaml) | Shared document permissions with creator, owner, review and archive checks |

The tool is the bundle entry point. Objects continue to own records. Installation, resource links and role descriptions do not assign people or grant independent record access. Recruitment uses explicit tool memberships. The other manifests declare `role_assignment: existing_policy`: their roles describe the current account, department and record-assignment checks. This migration does not add a role-grant engine to those tools.

## Editing and validating

1. Edit the YAML and increment `version` when releasing a changed definition. Change a skill's `prompt_version` when changing its instructions.
2. Run `npm run tools:generate` and review the source and generated diff.
3. Run `npm run check`, `npm test`, and `npm run build`, then test the affected browser flow.

`npm run tools:check` validates every supported manifest and compares the result with the committed browser-safe [`tool-catalog.json`](../src/generated/tool-catalog.json). Development startup, typechecking and production builds run this check. Missing, invalid or stale definitions fail the check. All sources are validated before generation writes the catalog. Production uses the static artifact without reading YAML from disk. Comments and formatting do not change the definition fingerprint.

[`tool-manifest-schema.ts`](../src/lib/tool-manifest-schema.ts) provides the shared schema, Recruitment's presentation extension and the Finance bundle contract. [`tool-adapters.ts`](../src/lib/tool-adapters.ts) lists supported implementations and their fixed policy, object, storage, role, audience, workflow, skill and import contracts. YAML authors can change descriptions, titles and supported defaults. Unknown references, extra permission rules, substituted audiences, arbitrary SQL/UI, duplicate YAML keys, custom tags and aliases are rejected. New tool implementations require reviewed code and permission tests before their references are accepted.

The compiler also checks that shared objects have identical definitions, that each manifest matches its directory, and that referenced dbt models exist in both `dbt/models/schema.yml` and a model SQL file. The Finance bundle's fingerprint covers its own definition and all five child fingerprints. Changing any child requires a fresh browser review fingerprint, even if the bundle's version is unchanged.

## Runtime bindings

| Area | Implementation |
| --- | --- |
| Catalog and object links | [`tool-manifests.ts`](../src/lib/tool-manifests.ts), catalog registration in [`db.ts`](../src/lib/db.ts) |
| Installation templates and history | [`workspace-templates.ts`](../src/lib/workspace-templates.ts), [`module-setup.ts`](../src/lib/module-setup.ts) |
| Organisation chart and directory | [`organisation.ts`](../src/lib/organisation.ts) |
| HR starter checklists and skill | [`hr-lifecycle-fields.ts`](../src/lib/hr-lifecycle-fields.ts), [`hr-lifecycle-ai.ts`](../src/lib/hr-lifecycle-ai.ts) |
| HRIS records, calculations and reference checks | [`hris.ts`](../src/lib/hris.ts), [`hris-calculations.ts`](../src/lib/hris-calculations.ts), [`hris-references.ts`](../src/lib/hris-references.ts) |
| Payroll status labels and operations | [`payroll.ts`](../src/lib/payroll.ts) |
| Finance catalog, import limits, ledger analysis and dashboard editing | [`finance.ts`](../src/lib/finance.ts), [`finance-file.ts`](../src/lib/finance-file.ts), [`ai-finance-ledger.ts`](../src/lib/ai-finance-ledger.ts), [`ai-finance-dashboard.ts`](../src/lib/ai-finance-dashboard.ts) |
| Recruitment defaults, roles, imports and design skill | [`recruitment-fields.ts`](../src/lib/recruitment-fields.ts), [`tool-role-definitions.ts`](../src/lib/tool-role-definitions.ts), [`recruitment.ts`](../src/lib/recruitment.ts), [`recruitment-ai.ts`](../src/lib/recruitment-ai.ts) |
| Project plans, tasks and history | [`projects.ts`](../src/lib/projects.ts), [workspace](../src/components/project-workspace.tsx) |
| Actions and shared document operations | [`team-tools.ts`](../src/lib/team-tools.ts) |
| Service desk, asset custody and supplier reviews | [`operations-tools.ts`](../src/lib/operations-tools.ts), [case access and transitions](../src/lib/workflow.ts), [workspace](../src/components/operations-workspace.tsx) |
| Reservations, stock movements and articles | [`workplace-tools.ts`](../src/lib/workplace-tools.ts), [workspace](../src/components/workplace-tools.tsx), [shared controls](../src/components/team-controls.tsx) |
| Decisions, risks and their extraction skills | [`team-tools.ts`](../src/lib/team-tools.ts), [`register-ai.ts`](../src/lib/register-ai.ts), [server actions](../app/team/[id]/actions.ts) |
| Registry metadata skill | [`document-registry-ai.ts`](../src/lib/document-registry-ai.ts), authenticated [API route](../app/api/team-documents/[domainId]/suggest/route.ts) |

Form, view, policy, workflow and storage identifiers reference existing supported implementations. The existing React components, shared field schemas, server operations and migrations remain responsible for rendering, validation, state transitions and authorization. YAML does not create arbitrary forms, routes, SQL migrations or workflow execution. Tools without an implemented AI action declare an empty `skills` mapping.

The HR checklist, Recruitment design, Finance ledger analysis, dashboard layout, registry metadata, decision extraction and risk extraction operations read their instructions and prompt versions from their manifests. Their existing structured output contracts and authorization checks still apply. HR starter tasks and Recruitment page defaults are copied into new drafts; saved plans and published pages are not rewritten. Registry suggestions recheck access after extraction and generation and never save a document. Provider failures preserve the manual path.

The shared **Tools → Skills** library uses [versioned task definitions](../src/lib/workspace-skills.ts) and a [common draft operation](../src/lib/skill-run.ts). These worksheets can run on pasted text or a permitted source without a tool installation of their own. The document tools require their own installation and a current, unarchived record. [Agent templates](../src/lib/agent-templates.ts) explicitly list their allowed review skills. The [authenticated route](../app/api/skills/route.ts) accepts a skill ID and version, plus text or a source reference. The operation checks access before and after generation and validates quotes against the supplied sources. It records activity metadata and returns an editable draft. Adding a worksheet provides no new record actions.

## SQLite and dbt

Operational table bindings identify existing SQLite storage. Migrations remain in `db.ts`. Organisation chart and HR share the Employee list object; Document review and Document registry share the same Documents object and version history. They do not create duplicate record stores.

Budget vs actuals, Financial reports and Month-end review identify the existing `gl_accounts`, `gl_cost_centres`, `gl_journals` and `gl_journal_lines` dbt models with `dbt_usage: catalog_reference`. These models belong to the separate local table fixture. Finance operations continue to use their SQLite ledger; the manifests do not turn the fixture into a live Finance data source. The dbt YAML retains its own table access policies. Other tools explicitly list no dbt models. No warehouse policy, record access or dbt execution is granted by a tool reference.

## Review and installed data

Template setup and department tool settings show each bundle's version, tools, objects, roles, forms, pages, imports and skills. Installation remains an authorized human action. The browser sends the reviewed fingerprint; a different current fingerprint produces a reload instruction. New installation events store the version, fingerprint and approver, omitting prompts and record content. Repeated installation is idempotent. Earlier history remains readable without manifest metadata. The legacy shared Finance installer records the same bundle evidence.

Existing catalog IDs, department placements, user roles, candidate records, CVs, employee plans, payroll batches, financial records, actions and document versions remain in the database. Uninstalling retains those records; reinstalling reuses the existing objects. Published app and role versions retain their current guarantees. Manifest versions identify code-controlled definitions and installation evidence; they do not pin an independent runtime per department or automatically publish a change.

## Verification

The subsequent [record-workflow verification](tool-verification.md) exercises the original twelve tools beyond installation and records corrections to Finance's advertised TSV support and Payroll's connection-form audience. Budget vs actuals, Budget planner, Reforecast and Payroll now use v2 manifests; Finance's installation fingerprint includes its child definitions.

On 13 December 2026, typechecking, all 176 tests and the production build passed. Catalog tests check agreement between all YAML sources and generated data, actual SQLite tables, shared-object conflicts, missing dbt models, all eight templates' allow/deny and stale-fingerprint boundaries, installation idempotency and uninstall/reinstall. Skill tests cover validated provider success, invalid output, missing configuration, provider failures, current membership and access revoked during generation. Existing tool tests continue to exercise record permissions, exports, stale updates and history.

A production browser pass used a copy of the earlier fictional recruitment workspace. The owner reviewed and installed the five-tool Finance bundle through Templates and added the remaining six templates through department settings. New events displayed v1 and the earlier Recruitment event remained readable. All twelve tool pages and the Payroll payments view opened through the catalog. The manual onboarding form showed the four YAML starter tasks. A member was denied direct tool-settings access, while the five existing candidate profiles and their stages remained available under their prior Recruiter role. The Finance review disclosure opened by keyboard and fit a 390px viewport without horizontal overflow.

Separate live checks with `gpt-4.1-mini` passed for the YAML-backed HR checklist, ledger analysis and document-registry metadata skills. Traces retained `lifecycle-checklist-v4`, `finance-analysis-v2` and `registry-metadata-v1`. Only synthetic inputs were used, and no plan, variance or document was automatically saved. Recruitment's earlier live design check and synthetic failure checks remain documented in [Recruitment](recruitment.md).
