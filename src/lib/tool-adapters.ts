// Supported implementation contracts. Labels and instructions live in YAML;
// these references constrain what the application can execute or expose.
export const workspaceTemplateIds = ["organisation-chart", "employee-lifecycle", "recruitment", "payroll-handoff",
  "finance-suite", "action-tracker", "document-review", "document-registry"] as const;
export const libraryToolIds = ["organisation-chart", "employee-lifecycle", "payroll-handoff", "finance-actuals", "finance-planner",
  "finance-forecast", "finance-spend-tool", "finance-close", "action-tracker", "document-review", "document-registry"] as const;
export type LibraryToolId = typeof libraryToolIds[number];
export const financeToolIds = ["finance-actuals", "finance-planner", "finance-forecast", "finance-spend-tool", "finance-close"] as const;

const employeeTables = ["users", "employee_profile_events", "directory_people", "directory_person_events"];
const documentTables = ["review_documents", "review_document_versions", "review_document_comments", "review_document_events", "review_document_checks"];
const planTables = ["finance_versions", "finance_lines", "finance_events"];
const ledgerModels = ["gl_accounts", "gl_cost_centres", "gl_journals", "gl_journal_lines"];

type Form = readonly [implementation: string, contract: string, audience: string];
type View = readonly [implementation: string, audience: string];
type Skill = readonly [implementation: string, input: string, output: string, promptPrefix: string];
type Import = { implementation: string; max_bytes: number; extensions: string[]; max_rows?: number };
type Adapter = { kind: string; objects: Record<string, string>; tables: string[]; dbt: string[]; policy: string; roles: string[];
  forms: Record<string, Form>; views: Record<string, View>; skills: Record<string, Skill>;
  workflow: string; states: string[]; imports: Record<string, Import> };
const fileImport = (implementation: string): Import => ({ implementation, max_bytes: 2_000_000, max_rows: 5000, extensions: ["csv", "tsv", "xlsx"] });
const documentImport: Import = { implementation: "documents.file.v1", max_bytes: 5_242_880, extensions: ["pdf", "docx", "xlsx", "csv", "txt"] };
const documentForms = {
  upload: ["documents.upload", "documents.version.v1", "department_member"],
  comment: ["documents.comment", "documents.comment.v1", "department_member"],
  review: ["documents.review", "documents.review.v1", "department_admin"],
} satisfies Record<string, Form>;

export const libraryToolAdapters: Record<LibraryToolId, Adapter> = {
  "organisation-chart": {
    kind: "organisation_chart", objects: { employees: "employee_list" }, tables: employeeTables, dbt: [],
    policy: "organisation.directory.v1", roles: ["function_owner", "signed_in"],
    forms: { person: ["organisation.person", "organisation.person.v1", "function_owner"], profile: ["organisation.profile", "organisation.profile.v1", "function_owner"] },
    views: { chart: ["organisation.chart", "signed_in"], employees: ["organisation.employees", "signed_in"] },
    skills: {}, workflow: "organisation.directory.v1", states: ["active", "archived"], imports: {},
  },
  "employee-lifecycle": {
    kind: "employee_lifecycle", objects: { employees: "employee_list" }, tables: [...employeeTables, "hr_lifecycle_plans", "hr_lifecycle_tasks", "hr_lifecycle_events"], dbt: [],
    policy: "lifecycle.coordinator-assignee.v1", roles: ["coordinator", "assignee"],
    forms: { plan: ["lifecycle.plan", "lifecycle.plan.v1", "hr_coordinator"], task: ["lifecycle.task", "lifecycle.task.v1", "coordinator_or_assignee"] },
    views: { workspace: ["lifecycle.workspace", "department_member"], plan: ["lifecycle.plan", "coordinator_or_assignee"] },
    skills: { checklist: ["lifecycle.checklist.v1", "lifecycle.checklist-input.v1", "lifecycle.checklist-draft.v1", "lifecycle-checklist"] },
    workflow: "lifecycle.tasks.v1", states: ["open", "completed", "cancelled"], imports: {},
  },
  "payroll-handoff": {
    kind: "payroll_handoff", objects: { "payroll-batches": "payroll_batches" }, tables: ["payroll_connections", "payroll_batches", "payroll_batch_events"], dbt: [],
    policy: "payroll.coordinator-reviewer.v1", roles: ["coordinator", "finance_reviewer"],
    forms: { connection: ["payroll.connection", "payroll.connection.v1", "function_owner"], batch: ["payroll.batch", "payroll.batch.v1", "hr_coordinator"], decision: ["payroll.decision", "payroll.decision.v1", "assigned_finance_reviewer"] },
    views: { payroll: ["payroll.workspace", "hr_coordinator"], payments: ["payroll.payments", "finance_admin"] },
    skills: {}, workflow: "payroll.handoff.v1", states: ["draft", "submitted", "returned", "approved", "paid"], imports: {},
  },
  "finance-actuals": {
    kind: "finance_actuals", objects: { "finance-ledger": "finance_ledger", "finance-budgets": "finance_budgets" },
    tables: ["finance_imports", "finance_ledger_entries", ...planTables, "finance_variances", "finance_closes"], dbt: ledgerModels,
    policy: "finance.department.v1", roles: ["administrator", "member", "variance_assignee"],
    forms: { upload: ["finance.ledger-upload", "finance.ledger-file.v1", "department_admin"], question: ["finance.ledger-question", "finance.ledger-question.v1", "department_member"], variance: ["finance.variance", "finance.variance.v1", "department_member"] },
    views: { actuals: ["finance.actuals", "department_member"], postings: ["finance.postings", "department_member"] },
    skills: { analysis: ["finance.ledger-analysis.v1", "finance.ledger-evidence.v1", "finance.ledger-answer.v1", "finance-analysis"] },
    workflow: "finance.variances.v1", states: ["open", "resolved"], imports: { ledger: fileImport("finance.ledger-file.v1") },
  },
  "finance-planner": {
    kind: "finance_planner", objects: { "finance-budgets": "finance_budgets" }, tables: [...planTables, "finance_closes"], dbt: [],
    policy: "finance.department.v1", roles: ["administrator", "member"],
    forms: { upload: ["finance.budget-upload", "finance.plan-file.v1", "department_member"], approval: ["finance.plan-approval", "finance.plan-approval.v1", "department_admin"] },
    views: { budgets: ["finance.budgets", "department_member"] }, skills: {}, workflow: "finance.plan.v1", states: ["draft", "approved"], imports: { budget: fileImport("finance.plan-file.v1") },
  },
  "finance-forecast": {
    kind: "finance_forecast", objects: { "finance-budgets": "finance_budgets" }, tables: [...planTables, "finance_closes"], dbt: [],
    policy: "finance.department.v1", roles: ["administrator", "member"],
    forms: { upload: ["finance.forecast-upload", "finance.plan-file.v1", "department_member"], approval: ["finance.plan-approval", "finance.plan-approval.v1", "department_admin"] },
    views: { forecasts: ["finance.forecasts", "department_member"] }, skills: {}, workflow: "finance.plan.v1", states: ["draft", "approved"], imports: { forecast: fileImport("finance.plan-file.v1") },
  },
  "finance-spend-tool": {
    kind: "finance_spend_tool", objects: { "finance-spend": "finance_spend", "finance-budgets": "finance_budgets" },
    tables: ["finance_spend", ...planTables, "finance_ledger_entries", "finance_closes"], dbt: [],
    policy: "finance.department.v1", roles: ["administrator", "member"],
    forms: { request: ["finance.spend-request", "finance.spend.v1", "department_member"], decision: ["finance.spend-decision", "finance.spend-decision.v1", "department_admin"], reconcile: ["finance.spend-reconcile", "finance.spend-reconcile.v1", "department_admin"] },
    views: { spend: ["finance.spend", "department_member"] }, skills: {}, workflow: "finance.spend.v1", states: ["pending", "approved", "declined"], imports: {},
  },
  "finance-close": {
    kind: "finance_close", objects: { "finance-ledger": "finance_ledger", "finance-reviews": "finance_reviews" },
    tables: ["finance_closes", "finance_variances", "finance_ledger_entries", ...planTables], dbt: ledgerModels,
    policy: "finance.department.v1", roles: ["administrator", "member", "variance_assignee"],
    forms: { variance: ["finance.variance", "finance.variance.v1", "department_member"], signoff: ["finance.close", "finance.close.v1", "department_admin"] },
    views: { close: ["finance.close", "department_member"] }, skills: {}, workflow: "finance.close.v1", states: ["open", "signed"], imports: {},
  },
  "action-tracker": {
    kind: "action_tracker", objects: { "team-actions": "team_actions" }, tables: ["team_actions", "team_action_events"], dbt: [],
    policy: "actions.department-assignee.v1", roles: ["administrator", "member", "assignee"],
    forms: { create: ["actions.create", "actions.action.v1", "department_member"], update: ["actions.update", "actions.update.v1", "admin_or_assignee"] },
    views: { workspace: ["actions.workspace", "department_member"], detail: ["actions.detail", "department_member"] }, skills: {}, workflow: "actions.transitions.v1", states: ["open", "done"], imports: {},
  },
  "document-review": {
    kind: "document_review", objects: { "review-documents": "review_documents" }, tables: documentTables, dbt: [],
    policy: "documents.department.v1", roles: ["administrator", "member", "creator_or_owner"], forms: documentForms,
    views: { workspace: ["documents.review", "department_member"] }, skills: {}, workflow: "documents.versions.v1", states: ["pending", "approved", "returned"], imports: { document: documentImport },
  },
  "document-registry": {
    kind: "document_registry", objects: { "review-documents": "review_documents" }, tables: documentTables, dbt: [],
    policy: "documents.department.v1", roles: ["administrator", "member", "creator_or_owner"],
    forms: { ...documentForms, metadata: ["documents.metadata", "documents.metadata.v1", "creator_or_admin"], confirm: ["documents.confirm-current", "documents.confirm-current.v1", "owner_or_admin"] },
    views: { registry: ["documents.registry", "department_member"] },
    skills: { metadata: ["documents.metadata.v1", "documents.source.v1", "documents.metadata-proposal.v1", "registry-metadata"] },
    workflow: "documents.registry.v1", states: ["pending", "approved", "returned"], imports: { document: documentImport },
  },
};
