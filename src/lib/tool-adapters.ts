// Supported implementation contracts. Labels and instructions live in YAML;
// these references constrain what the application can execute or expose.
export const registerToolIds = ["decision-log", "risk-register"] as const;
export type RegisterToolId = typeof registerToolIds[number];
export const operationsToolIds = ["service-desk", "asset-register", "supplier-directory"] as const;
export type OperationsToolId = typeof operationsToolIds[number];
export const workplaceToolIds = ["resource-bookings", "stock-control", "knowledge-base"] as const;
export type WorkplaceToolId = typeof workplaceToolIds[number];
const departmentToolIds = ["action-tracker", "document-review", "document-registry",
  ...registerToolIds, ...operationsToolIds, ...workplaceToolIds, "project-management", "hris"] as const;
export const workspaceTemplateIds = ["organisation-chart", "employee-lifecycle", "recruitment", "payroll-handoff",
  "finance-suite", ...departmentToolIds] as const;
export const libraryToolIds = ["organisation-chart", "employee-lifecycle", "payroll-handoff", "finance-actuals", "finance-planner",
  "finance-forecast", "finance-spend-tool", "finance-close", "finance-reports", ...departmentToolIds] as const;
export type LibraryToolId = typeof libraryToolIds[number];
export const financeToolIds = ["finance-actuals", "finance-planner", "finance-forecast", "finance-spend-tool", "finance-close", "finance-reports"] as const;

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

function registerAdapter(kind: string, object: string, skill: string): Adapter {
  return {
    kind, objects: { [object]: object.replaceAll("-", "_") }, tables: ["team_entries", "team_entry_events"], dbt: [],
    policy: "register.department.v1", roles: ["administrator", "member"],
    forms: { create: ["register.create", "register.entry.v1", "department_member"],
      ...(kind === "risk_register" ? { review: ["risks.review", "risks.review.v1", "department_admin"] as const } : {}),
      change: ["register.change", "register.status.v1", "department_admin"] },
    views: { workspace: ["register.workspace", "department_member"] },
    skills: { extract: [`register.${skill}.v1`, "register.notes.v1", "register.suggestions.v1", skill] },
    workflow: "register.transitions.v1", states: ["active", "closed"], imports: {},
  };
}

export const libraryToolAdapters: Record<LibraryToolId, Adapter> = {
  hris: {
    kind: "hris", objects: { "team-employment": "team_employment" },
    tables: ["hr_terms", "hr_policies", "hr_policy_rules", "hr_policy_holidays", "hr_service_plans", "hr_service_bands", "hr_service_grants", "hr_time", "hr_adjustments", "hr_statements", "hr_documents", "hr_corrections"], dbt: [],
    policy: "hris.department.v1", roles: ["employee", "manager", "hr", "owner"],
    forms: { time: ["hris.time", "hris.time.v1", "department_member"],
      review: ["hris.review", "hris.review.v1", "reporting_manager"], terms: ["hris.terms", "hris.terms.v1", "hr_coordinator"],
      rules: ["hris.rules", "hris.rules.v1", "hr_coordinator"], approve: ["hris.approve", "hris.approve.v1", "function_owner"],
      pay: ["hris.pay", "hris.pay.v1", "hr_coordinator"] },
    views: { workspace: ["hris.workspace", "department_member"] },
    skills: { policy: ["hris.policy.v1", "hris.source.v1", "hris.suggestions.v1", "hris-policy"] },
    workflow: "hris.review.v1", states: ["pending", "approved", "declined", "cancelled"], imports: {},
  },
  "project-management": {
    kind: "project_management", objects: { "team-projects": "team_projects" },
    tables: ["team_projects", "project_tasks", "project_events"], dbt: [],
    policy: "projects.department.v1", roles: ["administrator", "member", "lead", "assignee"],
    forms: { create: ["projects.create", "projects.plan.v1", "department_member"],
      edit: ["projects.edit", "projects.edit.v1", "lead_or_admin"],
      task: ["projects.task", "projects.task.v1", "department_member"],
      update: ["projects.update", "projects.update.v1", "lead_admin_or_assignee"] },
    views: { workspace: ["projects.workspace", "department_member"], board: ["projects.board", "department_member"] },
    skills: {}, workflow: "projects.transitions.v1", states: ["todo", "doing", "blocked", "done"], imports: {},
  },
  "resource-bookings": {
    kind: "resource_bookings", objects: { "team-bookings": "team_bookings" },
    tables: ["team_booking_resources", "team_bookings"], dbt: [],
    policy: "bookings.department.v1", roles: ["administrator", "member"],
    forms: { resource: ["bookings.resource", "bookings.resource.v1", "department_admin"],
      book: ["bookings.book", "bookings.book.v1", "department_member"],
      cancel: ["bookings.cancel", "bookings.cancel.v1", "organiser_or_admin"] },
    views: { workspace: ["bookings.workspace", "department_member"] }, skills: {},
    workflow: "bookings.transitions.v1", states: ["booked", "cancelled"], imports: {},
  },
  "stock-control": {
    kind: "stock_control", objects: { "team-stock": "team_stock" },
    tables: ["team_stock_items", "team_stock_movements", "team_handoffs"], dbt: [],
    policy: "stock.department.v1", roles: ["administrator", "member"],
    forms: { item: ["stock.item", "stock.item.v1", "department_admin"],
      use: ["stock.use", "stock.use.v1", "department_member"],
      adjust: ["stock.adjust", "stock.adjust.v1", "department_admin"],
      purchase: ["stock.purchase", "stock.purchase.v1", "department_member"] },
    views: { workspace: ["stock.workspace", "department_member"] }, skills: {},
    workflow: "stock.transitions.v1", states: ["available", "low", "empty"], imports: {},
  },
  "knowledge-base": {
    kind: "knowledge_base", objects: { "team-articles": "team_articles" },
    tables: ["team_articles", "team_article_versions", "team_article_sources"], dbt: [],
    policy: "knowledge.department.v1", roles: ["administrator", "member"],
    forms: { draft: ["knowledge.draft", "knowledge.draft.v1", "department_admin"],
      worksheet: ["knowledge.worksheet", "knowledge.worksheet.v1", "department_admin"],
      publish: ["knowledge.publish", "knowledge.publish.v1", "department_admin"],
      archive: ["knowledge.archive", "knowledge.archive.v1", "department_admin"] },
    views: { workspace: ["knowledge.workspace", "department_member"] }, skills: {},
    workflow: "knowledge.transitions.v1", states: ["draft", "published", "archived"], imports: {},
  },
  "service-desk": {
    kind: "service_desk", objects: { "service-cases": "service_cases" },
    tables: ["processes", "process_versions", "service_routes", "cases", "case_events", "team_handoffs"], dbt: [],
    policy: "service.participants.v1", roles: ["member", "participant"],
    forms: { request: ["service.request", "service.intake.v1", "signed_in"],
      respond: ["service.respond", "service.decision.v1", "assigned_participant"],
      followup: ["service.followup", "service.followup.v1", "assigned_participant"] },
    views: { workspace: ["service.workspace", "department_member"] }, skills: {},
    workflow: "service.transitions.v1", states: ["service_assigned", "in_progress", "needs_information", "resolved", "closed"], imports: {},
  },
  "asset-register": {
    kind: "asset_register", objects: { "team-assets": "team_assets" },
    tables: ["team_assets", "team_resource_events"], dbt: [],
    policy: "assets.department.v1", roles: ["administrator", "member"],
    forms: { create: ["assets.create", "assets.record.v1", "department_admin"],
      change: ["assets.change", "assets.change.v1", "department_admin"] },
    views: { workspace: ["assets.workspace", "department_member"] }, skills: {},
    workflow: "assets.transitions.v1", states: ["available", "issued", "retired"], imports: {},
  },
  "supplier-directory": {
    kind: "supplier_directory", objects: { "team-suppliers": "team_suppliers" },
    tables: ["team_suppliers", "team_resource_events"], dbt: [],
    policy: "suppliers.department.v1", roles: ["administrator", "member"],
    forms: { create: ["suppliers.create", "suppliers.record.v1", "department_admin"],
      change: ["suppliers.change", "suppliers.change.v1", "department_admin"] },
    views: { workspace: ["suppliers.workspace", "department_member"] }, skills: {},
    workflow: "suppliers.transitions.v1", states: ["active", "archived"], imports: {},
  },
  "decision-log": registerAdapter("decision_log", "team-decisions", "extract-decisions"),
  "risk-register": registerAdapter("risk_register", "team-risks", "extract-risks"),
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
    kind: "payroll_handoff", objects: { "payroll-batches": "payroll_batches" }, tables: ["payroll_connections", "payroll_batches", "payroll_batch_events",
      "payroll_sources", "payroll_account_maps", "payroll_accounts", "payroll_posting_plans", "payroll_journals", "finance_imports", "finance_ledger_entries"], dbt: [],
    policy: "payroll.coordinator-reviewer.v1", roles: ["coordinator", "finance_reviewer"],
    forms: { mapping: ["payroll.mapping","payroll.mapping.v1","finance_admin"], connection: ["payroll.connection", "payroll.connection.v1", "function_owner"], batch: ["payroll.batch", "payroll.batch.v1", "hr_coordinator"], decision: ["payroll.decision", "payroll.decision.v1", "assigned_finance_reviewer"] },
    views: { payroll: ["payroll.workspace", "hr_coordinator"], payments: ["payroll.payments", "finance_admin"] },
    skills: {}, workflow: "payroll.handoff.v1", states: ["draft", "submitted", "returned", "approved", "paid", "reversed"], imports: {},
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
  "finance-reports": {
    kind: "finance_reports", objects: { "finance-ledger": "finance_ledger", "finance-dashboard":"finance_dashboard" },
    tables: ["finance_ledger_entries", "finance_report_versions", "finance_report_accounts", "finance_report_centers", "finance_dashboard_versions", "finance_versions", "finance_lines", "finance_closes", "finance_events", "payroll_account_maps", "payroll_journals"], dbt: ledgerModels,
    policy: "finance.department.v1", roles: ["administrator", "member"],
    forms: { accounts: ["finance.reporting-accounts", "finance.reporting-accounts.v1", "department_admin"] },
    views: { reports: ["finance.reports", "department_member"] }, skills: {
      layout: ["finance.dashboard-layout.v1","finance.dashboard-request.v1","finance.dashboard-proposal.v1","finance-dashboard"],
    }, workflow: "finance.reports.v1", states: ["incomplete", "ready"], imports: {},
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
