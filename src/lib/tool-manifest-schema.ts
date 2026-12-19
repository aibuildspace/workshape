import { z } from "zod";
import { libraryToolAdapters, libraryToolIds, financeToolIds } from "./tool-adapters";
import { recruitmentDesignSchema, validRecruitmentDesign } from "./recruitment-design-schema";

const name = z.string().trim().min(2).max(100);
const description = z.string().trim().min(10).max(500);
const role = z.object({ name, description }).strict();
function form<I extends string, C extends string, A extends string>(implementation: I, contract: C, audience: A) {
  return z.object({ title: name, implementation: z.literal(implementation), contract: z.literal(contract), audience: z.literal(audience) }).strict();
}
function view<I extends string, A extends string>(implementation: I, audience: A) {
  return z.object({ title: name, implementation: z.literal(implementation), audience: z.literal(audience) }).strict();
}

// This adapter supports Recruitment's existing operations. A manifest can reference
// them, but cannot define SQL, executable components, routes, or permission rules.
export const recruitmentToolManifestSchema = z.object({
  schema_version: z.literal(1), id: z.literal("recruitment"), version: z.number().int().positive().max(1_000_000),
  name, description, kind: z.literal("recruitment"),
  template: z.object({ description, suggested_department: name }).strict(),
  objects: z.object({ candidates: z.object({ id: z.literal("recruitment-candidates"), kind: z.literal("recruitment_candidates"), name, description }).strict() }).strict(),
  table_bindings: z.object({
    adapter: z.literal("recruitment.sqlite.v1"), object: z.literal("recruitment-candidates"),
    records: z.literal("recruitment_candidates"), attachments: z.literal("recruitment_candidate_cvs"),
    history: z.literal("recruitment_candidate_events"), vacancies: z.literal("recruitment_roles"),
    vacancy_versions: z.literal("recruitment_role_versions"), vacancy_history: z.literal("recruitment_role_events"),
    designs: z.literal("recruitment_designs"), design_history: z.literal("recruitment_design_events"),
    memberships: z.literal("tool_memberships"), membership_history: z.literal("tool_membership_events"),
    dbt_models: z.array(z.never()).length(0),
  }).strict(),
  roles: z.object({ administrator: role, recruiter: role, hiring_manager: role }).strict(),
  access_policy: z.literal("recruitment.participant-access.v1"),
  forms: z.object({
    vacancy: form("recruitment.vacancy", "recruitment.role.v1", "recruiter"),
    candidate: form("recruitment.candidate", "recruitment.candidate.v1", "recruiter"),
    application: form("recruitment.application", "recruitment.application.v1", "public"),
    review_request: form("recruitment.review-request", "recruitment.review-request.v1", "recruiter"),
    manager_review: form("recruitment.manager-review", "recruitment.manager-review.v1", "assigned_hiring_manager"),
    page_design: form("recruitment.page-design", "recruitment.design.v1", "recruiter"),
    team: form("recruitment.team", "recruitment.membership.v1", "administrator"),
  }).strict(),
  views: z.object({
    workspace: view("recruitment.workspace", "tool_member"),
    candidate: view("recruitment.candidate-profile", "candidate_participant"),
    careers: view("recruitment.careers", "public_published"),
    vacancy: view("recruitment.public-vacancy", "public_published"),
  }).strict(),
  imports: z.object({
    csv: z.object({ implementation: z.literal("recruitment.csv.v1"), max_bytes: z.literal(500_000), max_rows: z.literal(200),
      headers: z.tuple([z.literal("name"), z.literal("email"), z.literal("headline"), z.literal("location"), z.literal("summary"), z.literal("experience")]) }).strict(),
    cv: z.object({ implementation: z.literal("recruitment.cv.v1"), extensions: z.tuple([z.literal("pdf"), z.literal("docx")]), max_bytes: z.literal(5_242_880), review_required: z.literal(true) }).strict(),
  }).strict(),
  skills: z.object({ page_design: z.object({
    name, implementation: z.literal("recruitment.page-design.v1"), prompt_version: z.string().regex(/^recruitment-design-v[1-9][0-9]*$/),
    input_contract: z.literal("recruitment.design-brief.v1"), output_contract: z.literal("recruitment.design-proposal.v1"),
    review_required: z.literal(true), instructions: z.array(z.string().trim().min(10).max(1000)).min(1).max(12),
  }).strict() }).strict(),
  workflow: z.object({
    implementation: z.literal("recruitment.review.v1"),
    stages: z.object({ new: name, review: name, interview: name, offer: name, hired: name, closed: name }).strict(),
    review_required_for: z.tuple([z.literal("interview"), z.literal("offer"), z.literal("hired")]),
    terminal_stages: z.tuple([z.literal("hired"), z.literal("closed")]),
    publication: z.literal("function_owner"),
  }).strict(),
  defaults: z.object({ page_design: recruitmentDesignSchema.omit({ brandName: true }) }).strict(),
}).strict();

const manifestForm = z.object({ title: name, implementation: name, contract: name, audience: name }).strict();
const manifestView = z.object({ title: name, implementation: name, audience: name }).strict();
const manifestSkill = z.object({ name, implementation: name, input_contract: name, output_contract: name,
  prompt_version: name, review_required: z.literal(true), instructions: z.array(z.string().trim().min(10).max(1000)).min(1).max(20) }).strict();
const checklist = z.array(z.object({ title: z.string().trim().min(2).max(120), offset: z.number().int().min(-365).max(365) }).strict()).min(4).max(8);
export const lifecycleDefaultsSchema = z.object({ starter_checklists: z.object({ onboarding: checklist, offboarding: checklist }).strict() }).strict();

export const libraryToolManifestSchema = z.object({
  schema_version: z.literal(1), id: z.enum(libraryToolIds), version: z.number().int().positive().max(1_000_000), name, kind: name, description,
  template: z.object({ description, suggested_department: name }).strict().nullable(),
  objects: z.record(z.string(), z.object({ id: name, kind: name, name, description }).strict()),
  table_bindings: z.object({ adapter: name, operational: z.array(name).min(1).max(20), dbt_models: z.array(name).max(10),
    dbt_usage: z.enum(["none", "catalog_reference"]) }).strict(),
  access_policy: name, role_assignment: z.literal("existing_policy"), access_summary: description,
  roles: z.record(z.string(), role), forms: z.record(z.string(), manifestForm), views: z.record(z.string(), manifestView),
  imports: z.record(z.string(), z.object({ title: name, implementation: name, max_bytes: z.number().int().positive(),
    max_rows: z.number().int().positive().optional(), extensions: z.array(z.string().regex(/^[a-z0-9]+$/)).min(1).max(6) }).strict()),
  skills: z.record(z.string(), manifestSkill),
  workflow: z.object({ implementation: name, states: z.record(z.string(), name), summary: description }).strict(),
  defaults: z.union([z.object({}).strict(), lifecycleDefaultsSchema]),
}).strict();

export const toolManifestSchema = z.union([recruitmentToolManifestSchema, libraryToolManifestSchema]);
export type ToolManifest = z.infer<typeof toolManifestSchema>;
export type LibraryToolManifest = z.infer<typeof libraryToolManifestSchema>;

function same(actual: readonly string[], expected: readonly string[], at: string) {
  if (actual.length !== expected.length || new Set(actual).size !== actual.length || expected.some((id) => !actual.includes(id)))
    throw new Error(`Invalid tool manifest at ${at}: choose the supported references exactly once.`);
}

function validateAdapter(manifest: LibraryToolManifest) {
  const adapter = libraryToolAdapters[manifest.id];
  const check = (condition: boolean, at: string) => { if (!condition) throw new Error(`Invalid tool manifest at ${manifest.id}.${at}: unsupported implementation contract.`); };
  check(manifest.kind === adapter.kind, "kind");
  check(manifest.access_policy === adapter.policy, "access_policy");
  check(manifest.table_bindings.adapter === `${manifest.id}.sqlite.v1`, "table_bindings.adapter");
  same(manifest.table_bindings.operational, adapter.tables, "table_bindings.operational");
  same(manifest.table_bindings.dbt_models, adapter.dbt, "table_bindings.dbt_models");
  check(manifest.table_bindings.dbt_usage === (adapter.dbt.length ? "catalog_reference" : "none"), "table_bindings.dbt_usage");
  same(Object.keys(manifest.objects), Object.keys(adapter.objects), "objects");
  for (const [id, object] of Object.entries(manifest.objects)) check(object.id === id && object.kind === adapter.objects[id], `objects.${id}`);
  same(Object.keys(manifest.roles), adapter.roles, "roles");
  same(Object.keys(manifest.forms), Object.keys(adapter.forms), "forms");
  for (const [id, form] of Object.entries(manifest.forms)) {
    const [implementation, contract, audience] = adapter.forms[id];
    check(form.implementation === implementation && form.contract === contract && form.audience === audience, `forms.${id}`);
  }
  same(Object.keys(manifest.views), Object.keys(adapter.views), "views");
  for (const [id, view] of Object.entries(manifest.views)) {
    const [implementation, audience] = adapter.views[id];
    check(view.implementation === implementation && view.audience === audience, `views.${id}`);
  }
  same(Object.keys(manifest.skills), Object.keys(adapter.skills), "skills");
  for (const [id, skill] of Object.entries(manifest.skills)) {
    const [implementation, input, output, prefix] = adapter.skills[id];
    check(skill.implementation === implementation && skill.input_contract === input && skill.output_contract === output &&
      new RegExp(`^${prefix}-v[1-9][0-9]*$`).test(skill.prompt_version), `skills.${id}`);
  }
  same(Object.keys(manifest.imports), Object.keys(adapter.imports), "imports");
  for (const [id, input] of Object.entries(manifest.imports)) {
    const expected = adapter.imports[id];
    check(input.implementation === expected.implementation && input.max_bytes === expected.max_bytes && input.max_rows === expected.max_rows, `imports.${id}`);
    same(input.extensions, expected.extensions, `imports.${id}.extensions`);
  }
  check(manifest.workflow.implementation === adapter.workflow, "workflow.implementation");
  same(Object.keys(manifest.workflow.states), adapter.states, "workflow.states");
  check(financeToolIds.includes(manifest.id as typeof financeToolIds[number]) ? manifest.template === null : manifest.template !== null, "template");
  if (manifest.id === "employee-lifecycle") {
    const defaults = lifecycleDefaultsSchema.parse(manifest.defaults);
    for (const tasks of Object.values(defaults.starter_checklists)) {
      const titles = tasks.map(({ title }) => title.replace(/\s+/g, " ").toLowerCase());
      check(new Set(titles).size === tasks.length, "defaults.starter_checklists");
    }
  } else check(Object.keys(manifest.defaults).length === 0, "defaults");
}

export function validateToolManifest(raw: unknown): ToolManifest {
  const parsed = toolManifestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Invalid tool manifest at ${issue.path.join(".") || "root"}: ${issue.message}`);
  }
  if (parsed.data.id === "recruitment") {
    if (!validRecruitmentDesign({ brandName: "Manifest validation", ...parsed.data.defaults.page_design }))
      throw new Error("Invalid tool manifest: page sections must appear exactly once.");
  } else validateAdapter(parsed.data);
  return parsed.data;
}

export const financeBundleSchema = z.object({ schema_version: z.literal(1), id: z.literal("finance-suite"),
  version: z.number().int().positive().max(1_000_000), name, description, suggested_department: name,
  tool_ids: z.tuple([z.literal("finance-actuals"), z.literal("finance-planner"), z.literal("finance-forecast"), z.literal("finance-spend-tool"), z.literal("finance-close"), z.literal("finance-reports")]),
  object_ids: z.tuple([z.literal("finance-ledger"), z.literal("finance-budgets"), z.literal("finance-spend"), z.literal("finance-reviews"), z.literal("finance-dashboard")]),
  tool_names: name, object_names: name,
}).strict();
export type ToolBundle = z.infer<typeof financeBundleSchema>;
