# Tool manifests

All twelve built-in tools have a versioned `tool.yaml` under [`tools/`](../tools/). These definitions supply catalog entries and object links, installation templates, role descriptions, supported form and view references, imports, skills, workflow references and defaults. Finance retains its five-tool installation bundle in [`finance-suite/bundle.yaml`](../tools/finance-suite/bundle.yaml).

| Installation | Tool manifests | Existing access model |
| --- | --- | --- |
| Organisation chart | [`organisation-chart`](../tools/organisation-chart/tool.yaml) | Signed-in readers; function-owner directory administration |
| Onboarding and offboarding | [`employee-lifecycle`](../tools/employee-lifecycle/tool.yaml) | HR department administrators coordinate; members complete assigned tasks |
| Recruitment | [`recruitment`](../tools/recruitment/tool.yaml) | Explicit Administrator, Recruiter and Hiring manager tool roles |
| Payroll | [`payroll-handoff`](../tools/payroll-handoff/tool.yaml) | HR coordinators and the recorded Finance reviewer |
| Finance tools | [`finance-actuals`](../tools/finance-actuals/tool.yaml), [`finance-planner`](../tools/finance-planner/tool.yaml), [`finance-forecast`](../tools/finance-forecast/tool.yaml), [`finance-spend-tool`](../tools/finance-spend-tool/tool.yaml), [`finance-close`](../tools/finance-close/tool.yaml) | Current department membership, administration, ownership and assignment checks |
| Action tracker | [`action-tracker`](../tools/action-tracker/tool.yaml) | Department members; current assignee or administrator completes work |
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
| Payroll status labels and operations | [`payroll.ts`](../src/lib/payroll.ts) |
| Finance catalog, import limits and ledger skill | [`finance.ts`](../src/lib/finance.ts), [`finance-file.ts`](../src/lib/finance-file.ts), [`ai-finance-ledger.ts`](../src/lib/ai-finance-ledger.ts) |
| Recruitment defaults, roles, imports and design skill | [`recruitment-fields.ts`](../src/lib/recruitment-fields.ts), [`tool-role-definitions.ts`](../src/lib/tool-role-definitions.ts), [`recruitment.ts`](../src/lib/recruitment.ts), [`recruitment-ai.ts`](../src/lib/recruitment-ai.ts) |
| Actions and shared document operations | [`team-tools.ts`](../src/lib/team-tools.ts) |
| Registry metadata skill | [`document-registry-ai.ts`](../src/lib/document-registry-ai.ts), authenticated [API route](../app/api/team-documents/[domainId]/suggest/route.ts) |

Form, view, policy, workflow and storage identifiers reference existing supported implementations. The existing React components, shared field schemas, server operations and migrations remain responsible for rendering, validation, state transitions and authorization. YAML does not create arbitrary forms, routes, SQL migrations or workflow execution. Tools without an implemented AI action declare an empty `skills` mapping.

The HR checklist, Recruitment design, Finance ledger analysis and registry-metadata operations read their instructions and prompt versions from their manifests. Their existing structured output contracts and authorization checks still apply. HR starter tasks and Recruitment page defaults are copied into new drafts; saved plans and published pages are not rewritten. Registry suggestions recheck access after extraction and generation and never save a document. Provider failures preserve the manual path.

## SQLite and dbt

Operational table bindings identify existing SQLite storage. Migrations remain in `db.ts`. Organisation chart and HR share the Employee list object; Document review and Document registry share the same Documents object and version history. They do not create duplicate record stores.

Budget vs actuals and Month-end review identify the existing `gl_accounts`, `gl_cost_centres`, `gl_journals` and `gl_journal_lines` dbt models with `dbt_usage: catalog_reference`. These models belong to the separate local table fixture. Finance operations continue to use their SQLite ledger; the manifests do not turn the fixture into a live Finance data source. The dbt YAML retains its own table access policies. Other tools explicitly list no dbt models. No warehouse policy, record access or dbt execution is granted by a tool reference.

## Review and installed data

Template setup and department tool settings show each bundle's version, tools, objects, roles, forms, pages, imports and skills. Installation remains an authorized human action. The browser sends the reviewed fingerprint; a different current fingerprint produces a reload instruction. New installation events store the version, fingerprint and approver, omitting prompts and record content. Repeated installation is idempotent. Earlier history remains readable without manifest metadata. The legacy shared Finance installer records the same bundle evidence.

Existing catalog IDs, department placements, user roles, candidate records, CVs, employee plans, payroll batches, financial records, actions and document versions remain in the database. Uninstalling retains those records; reinstalling reuses the existing objects. Published app and role versions retain their current guarantees. Manifest versions identify code-controlled definitions and installation evidence; they do not pin an independent runtime per department or automatically publish a change.

## Verification

The subsequent [record-workflow verification](tool-verification.md) exercises all twelve tools beyond installation and records corrections to Finance's advertised TSV support and Payroll's connection-form audience. Budget vs actuals, Budget planner, Reforecast and Payroll now use v2 manifests; Finance's installation fingerprint includes its child definitions.

On 13 December 2026, typechecking, all 176 tests and the production build passed. Catalog tests check agreement between all YAML sources and generated data, actual SQLite tables, shared-object conflicts, missing dbt models, all eight templates' allow/deny and stale-fingerprint boundaries, installation idempotency and uninstall/reinstall. Skill tests cover validated provider success, invalid output, missing configuration, provider failures, current membership and access revoked during generation. Existing tool tests continue to exercise record permissions, exports, stale updates and history.

A production browser pass used a copy of the earlier fictional recruitment workspace. The owner reviewed and installed the five-tool Finance bundle through Templates and added the remaining six templates through department settings. New events displayed v1 and the earlier Recruitment event remained readable. All twelve tool pages and the Payroll payments view opened through the catalog. The manual onboarding form showed the four YAML starter tasks. A member was denied direct tool-settings access, while the five existing candidate profiles and their stages remained available under their prior Recruiter role. The Finance review disclosure opened by keyboard and fit a 390px viewport without horizontal overflow.

Separate live checks with `gpt-4.1-mini` passed for the YAML-backed HR checklist, ledger analysis and document-registry metadata skills. Traces retained `lifecycle-checklist-v4`, `finance-analysis-v2` and `registry-metadata-v1`. Only synthetic inputs were used, and no plan, variance or document was automatically saved. Recruitment's earlier live design check and synthetic failure checks remain documented in [Recruitment](recruitment.md).
