import { createHash, randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseDocument, stringify } from "yaml";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { WorkflowError } from "./workflow";

const roles = ["employee", "manager", "hr", "function_owner"] as const;
const role = z.enum(roles);
const identifier = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/);
const description = z.string().max(500).refine((value) => !/\{\{|\{%|\{#/.test(value),
  "Jinja expressions are not supported in descriptions.");
const column = z.object({
  name: identifier,
  description: description.optional(),
  data_tests: z.array(z.enum(["not_null", "unique"])).max(2).optional(),
}).strict();
export const dbtSecuritySchema = z.object({
  read_roles: z.array(role).min(1).max(4),
  insert_roles: z.array(role).max(4).optional(),
  write_roles: z.array(role).max(4).optional(),
  row_filter: z.object({ column: identifier, match: z.literal("actor_id"), roles: z.array(role).min(1).max(4) }).strict().optional(),
  masks: z.array(z.object({ column: identifier, clear_roles: z.array(role).max(4) }).strict()).max(50).optional(),
  edit_columns: z.array(z.object({ column: identifier, roles: z.array(role).min(1).max(4) }).strict()).max(50).optional(),
}).strict();
const model = z.object({
  name: identifier, description: description.optional(),
  columns: z.array(column).min(1).max(100),
  meta: z.object({ workshape_security: dbtSecuritySchema }).strict(),
}).strict();
export const dbtConfigSchema = z.object({ version: z.literal(2), models: z.array(model).max(50) }).strict();
export type DbtConfig = z.infer<typeof dbtConfigSchema>;
const draftModel = z.object({
  name: identifier, description: description.optional(), columns: z.array(column).max(100),
}).strict();
export const dbtModelDraftSchema = z.object({ version: z.literal(2), models: z.array(draftModel).max(50) }).strict();
export type DbtModelDraft = z.infer<typeof dbtModelDraftSchema>;

// OpenAI requires every output key. Convert nulls back to absent YAML properties.
const suggestedColumn = column.extend({
  description: description.nullable(),
  data_tests: column.shape.data_tests.unwrap().nullable(),
}).transform(({ name, description, data_tests }) => ({
  name, description: description ?? undefined, data_tests: data_tests ?? undefined,
}));
const suggestedModel = draftModel.extend({
  description: description.nullable(),
  columns: z.array(suggestedColumn).max(100).nullable(),
}).transform(({ name, description, columns }) => ({ name, description: description ?? undefined, columns: columns ?? [] }));
export const dbtModelSuggestionSchema = dbtModelDraftSchema.extend({ models: z.array(suggestedModel).max(50) });
export const dbtSecuritySuggestionSchema = dbtSecuritySchema.extend({
  insert_roles: dbtSecuritySchema.shape.insert_roles.unwrap().nullable(),
  write_roles: dbtSecuritySchema.shape.write_roles.unwrap().nullable(),
  row_filter: dbtSecuritySchema.shape.row_filter.unwrap().nullable(),
  masks: dbtSecuritySchema.shape.masks.unwrap().nullable(),
  edit_columns: dbtSecuritySchema.shape.edit_columns.unwrap().nullable(),
}).transform((policy) => Object.fromEntries(Object.entries(policy).filter(([, value]) => value !== null)))
  .pipe(dbtSecuritySchema);

type Model = DbtConfig["models"][number];
export function tableAccess(currentRole: Actor["role"], item: Model) {
  const policy = item.meta.workshape_security;
  const canRead = policy.read_roles.includes(currentRole) &&
    (!["employee", "manager"].includes(currentRole) || Boolean(policy.row_filter?.roles.includes(currentRole)));
  const rowColumn = policy.row_filter?.roles.includes(currentRole) ? policy.row_filter.column : null;
  const canInsert = canRead && item.name === "policy_fixture" && rowColumn === "requester_id" &&
    (policy.insert_roles ?? policy.write_roles ?? []).includes(currentRole);
  const canWrite = canRead && (policy.write_roles ?? []).includes(currentRole) && item.name === "policy_fixture" &&
    (!rowColumn || rowColumn === "requester_id");
  const masked = new Set((policy.masks ?? []).filter((mask) => !mask.clear_roles.includes(currentRole))
    .map((mask) => mask.column));
  const editableColumns = canWrite ? item.columns.map((field) => field.name)
    .filter((name) => ["answer", "notes"].includes(name) && !masked.has(name) &&
      (policy.edit_columns ? policy.edit_columns.some((grant) => grant.column === name && grant.roles.includes(currentRole)) : true)) : [];
  return { canRead, canInsert, canWrite, rowColumn, masked, editableColumns };
}

export function tablePolicyPreview(config: DbtConfig) {
  return config.models.map((item) => ({ model: item.name, roles: roles.map((currentRole) => {
    const access = tableAccess(currentRole, item);
    return { role: currentRole, scope: !access.canRead ? "none" : access.rowColumn ? "own rows" : "all rows",
      rowColumn: access.canRead ? access.rowColumn : null,
      canCreate: access.canInsert, canWrite: access.canWrite,
      editableColumns: access.editableColumns,
      maskedColumns: access.canRead ? [...access.masked] : [] };
  }) }));
}
type ConfigRow = { yaml: string; revision: number; updated_by: string; updated_at: string };
export function dbtProjectDir() { return resolve(process.env.WORKSHAPE_DBT_PROJECT_DIR || join(process.cwd(), "dbt")); }
export function dbtSchemaPath() { return join(dbtProjectDir(), "models", "schema.yml"); }
function readProjectYaml() {
  try { return readFileSync(dbtSchemaPath(), "utf8"); }
  catch { throw new WorkflowError("The local dbt/models/schema.yml file is unavailable.", 503); }
}
function fileHash(value: string) { return createHash("sha256").update(value).digest("hex"); }
function writeProjectYaml(value: string) {
  const destination = dbtSchemaPath();
  const temporary = `${destination}.${randomUUID()}.tmp`;
  const mode = statSync(destination).mode & 0o777;
  try { writeFileSync(temporary, value, { flag: "wx", mode }); renameSync(temporary, destination); }
  finally { rmSync(temporary, { force: true }); }
}

function requireOwner(actor: Actor) {
  if (actor.role !== "function_owner") throw new WorkflowError("Table configuration is unavailable.", 404);
}

function parseYaml(yaml: string, limit: number) {
  if (typeof yaml !== "string" || yaml.length > limit) throw new WorkflowError(`YAML must be under ${limit / 1000} KB.`, 400);
  const document = parseDocument(yaml, { strict: true, uniqueKeys: true });
  if (document.errors.length || document.warnings.length)
    throw new WorkflowError(document.errors[0]?.message ?? document.warnings[0]?.message ?? "Invalid YAML.", 400);
  try { return document.toJS({ maxAliasCount: 0 }) as unknown; }
  catch { throw new WorkflowError("YAML aliases are not supported.", 400); }
}

export function parseDbtConfig(yaml: string): DbtConfig {
  const parsed = dbtConfigSchema.safeParse(parseYaml(yaml, 60_000));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new WorkflowError(`Invalid table configuration at ${issue.path.join(".") || "root"}: ${issue.message}`, 400);
  }
  const config = parsed.data;
  const modelNames = new Set<string>();
  for (const item of config.models) {
    if (modelNames.has(item.name)) throw new WorkflowError(`Model ${item.name} is listed twice.`, 400);
    modelNames.add(item.name);
    const names = new Set<string>();
    for (const field of item.columns) {
      if (names.has(field.name)) throw new WorkflowError(`Column ${field.name} is listed twice in ${item.name}.`, 400);
      names.add(field.name);
      if (new Set(field.data_tests ?? []).size !== (field.data_tests ?? []).length)
        throw new WorkflowError(`Duplicate data test on ${item.name}.${field.name}.`, 400);
    }
    const policy = item.meta.workshape_security;
    if (new Set(policy.read_roles).size !== policy.read_roles.length) throw new WorkflowError(`Duplicate read role on ${item.name}.`, 400);
    if (new Set(policy.write_roles ?? []).size !== (policy.write_roles ?? []).length)
      throw new WorkflowError(`Duplicate write role on ${item.name}.`, 400);
    if ((policy.write_roles ?? []).some((entry) => !policy.read_roles.includes(entry)))
      throw new WorkflowError(`Write role must also have read access on ${item.name}.`, 400);
    if (new Set(policy.insert_roles ?? []).size !== (policy.insert_roles ?? []).length)
      throw new WorkflowError(`Duplicate insert role on ${item.name}.`, 400);
    if (policy.insert_roles?.some((entry) => item.name !== "policy_fixture" ||
        !policy.read_roles.includes(entry) || policy.row_filter?.column !== "requester_id" ||
        !policy.row_filter.roles.includes(entry)))
      throw new WorkflowError(`Insert roles need read access and a requester_id row filter on the local fixture.`, 400);
    if (policy.row_filter) {
      if (!names.has(policy.row_filter.column)) throw new WorkflowError(`Row filter column is missing on ${item.name}.`, 400);
      if (policy.row_filter.roles.some((entry) => !policy.read_roles.includes(entry)))
        throw new WorkflowError(`Row filter role must also have read access on ${item.name}.`, 400);
    }
    const masked = new Set<string>();
    for (const mask of policy.masks ?? []) {
      if (!names.has(mask.column) || masked.has(mask.column)) throw new WorkflowError(`Invalid masked column on ${item.name}.`, 400);
      masked.add(mask.column);
      if (mask.clear_roles.some((entry) => !policy.read_roles.includes(entry)))
        throw new WorkflowError(`Mask clear role must also have read access on ${item.name}.`, 400);
    }
    const editable = new Set<string>();
    for (const grant of policy.edit_columns ?? []) {
      if (!names.has(grant.column) || editable.has(grant.column))
        throw new WorkflowError(`Invalid editable column on ${item.name}.`, 400);
      if (item.name !== "policy_fixture" || !["answer", "notes"].includes(grant.column))
        throw new WorkflowError(`Cell editing is unsupported for ${item.name}.${grant.column}.`, 400);
      editable.add(grant.column);
      if (new Set(grant.roles).size !== grant.roles.length ||
          grant.roles.some((entry) => !(policy.write_roles ?? []).includes(entry)))
        throw new WorkflowError(`Editable column roles must be unique write roles on ${item.name}.`, 400);
      const mask = policy.masks?.find((entry) => entry.column === grant.column);
      if (mask && grant.roles.some((entry) => !mask.clear_roles.includes(entry)))
        throw new WorkflowError(`A masked role cannot edit ${item.name}.${grant.column}.`, 400);
    }
  }
  return config;
}

export function draftModelConfig(current: DbtConfig, proposed: DbtModelDraft): DbtConfig {
  const offered = new Map(proposed.models.map((item) => [item.name, item]));
  const originalNames = new Set(current.models.map((item) => item.name));
  const retained = current.models.map((item) => {
    const next = offered.get(item.name);
    if (!next) return item;
    const changes = new Map(next.columns.map((field) => [field.name, field]));
    if (changes.size !== next.columns.length) throw new WorkflowError(`Model ${item.name} has duplicate column suggestions.`, 400);
    const columns = item.columns.map((field) => {
      const change = changes.get(field.name);
      changes.delete(field.name);
      return change ? { name: field.name, description: change.description ?? field.description,
        data_tests: change.data_tests ?? field.data_tests } : field;
    });
    return { ...item, description: next.description ?? item.description, columns: [...columns, ...changes.values()] };
  });
  const added = proposed.models.filter((item) => !originalNames.has(item.name)).map((item) => ({
    ...item, meta: { workshape_security: { read_roles: ["function_owner" as const], write_roles: [] } },
  }));
  return parseDbtConfig(stringify({ version: 2, models: [...retained, ...added] }));
}

export function draftSecurityConfig(current: DbtConfig, modelName: string, proposed: unknown): DbtConfig {
  const security = dbtSecuritySchema.safeParse(proposed);
  if (!security.success) {
    const issue = security.error.issues[0];
    throw new WorkflowError(`Invalid permissions at ${issue.path.join(".") || "root"}: ${issue.message}`, 400);
  }
  if (!current.models.some((item) => item.name === modelName)) throw new WorkflowError("Table not found.", 404);
  const config = parseDbtConfig(stringify({ ...current, models: current.models.map((item) =>
    item.name === modelName ? { ...item, meta: { workshape_security: security.data } } : item) }));
  const failed = checkTablePolicies(config).find((item) => !item.passed);
  if (failed) throw new WorkflowError(`Suggested access policy needs attention: ${failed.check}.`, 400);
  return config;
}

export function draftTableEditGrant(yaml: string, input: unknown) {
  const parsed = z.object({ model: identifier, role, column: z.enum(["answer", "notes"]), allowed: z.boolean() }).strict()
    .safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose a valid edit grant.", 400);
  const config = parseDbtConfig(yaml);
  const item = config.models.find((model) => model.name === parsed.data.model);
  if (!item || item.name !== "policy_fixture" || !item.columns.some((field) => field.name === parsed.data.column))
    throw new WorkflowError("This column does not support inline editing.", 400);
  const { role: currentRole, column: fieldName, allowed } = parsed.data;
  const access = tableAccess(currentRole, item);
  if (allowed && (!access.canWrite || access.masked.has(fieldName)))
    throw new WorkflowError("This role needs write access and an unmasked value before it can edit this column.", 400);
  const existing = item.meta.workshape_security.edit_columns ?? (["answer", "notes"] as const)
    .filter((name) => item.columns.some((field) => field.name === name))
    .map((name) => ({ column: name, roles: roles.filter((entry) => tableAccess(entry, item).editableColumns.includes(name)) }));
  const grants = (["answer", "notes"] as const)
    .filter((name) => item.columns.some((field) => field.name === name))
    .map((name) => ({ column: name, roles: roles.filter((entry) => entry === currentRole && name === fieldName
      ? allowed : Boolean(existing.find((grant) => grant.column === name)?.roles.includes(entry))) }))
    .filter((grant) => grant.roles.length > 0);
  item.meta.workshape_security.edit_columns = grants;
  return stringify(parseDbtConfig(stringify(config)));
}

export function activeDbtConfig() {
  const row = db().prepare("SELECT yaml, revision FROM dbt_config WHERE id = 1").get() as
    { yaml: string; revision: number } | undefined;
  const projectYaml = readProjectYaml();
  if (row && row.yaml !== projectYaml)
    throw new WorkflowError("The dbt YAML file changed on disk. An administrator must review it first.", 409);
  return { config: parseDbtConfig(row?.yaml ?? projectYaml), revision: row?.revision ?? 0 };
}

export function tableConfig(actor: Actor) {
  requireOwner(actor);
  const row = db().prepare("SELECT yaml, revision, updated_by, updated_at FROM dbt_config WHERE id = 1").get() as ConfigRow | undefined;
  const projectYaml = readProjectYaml();
  const run = db().prepare("SELECT revision, passed, report, created_at FROM dbt_config_runs ORDER BY id DESC LIMIT 1")
    .get() as { revision: number; passed: number; report: string; created_at: string } | undefined;
  const build = db().prepare("SELECT revision, status, results, created_at FROM dbt_build_runs ORDER BY id DESC LIMIT 1")
    .get() as { revision: number; status: string; results: string; created_at: string } | undefined;
  return { yaml: row?.yaml ?? projectYaml, fileYaml: row && row.yaml !== projectYaml ? projectYaml : null,
    fileHash: fileHash(projectYaml), fileChanged: Boolean(row && row.yaml !== projectYaml),
    revision: row?.revision ?? 0, updatedAt: row?.updated_at ?? null,
    policyPreview: tablePolicyPreview(parseDbtConfig(row?.yaml ?? projectYaml)),
    lastRun: run ? { revision: run.revision, passed: Boolean(run.passed), report: JSON.parse(run.report) as PolicyCheck[], createdAt: run.created_at } : null,
    lastBuild: build ? { revision: build.revision, ...JSON.parse(build.results) as {
      status: "passed" | "failed" | "unavailable" | "blocked"; message: string;
      resources: Array<{ name: string; status: string }> }, createdAt: build.created_at } : null };
}

function policyForTable(config: DbtConfig, name: string) {
  const model = config.models.find((item) => item.name === name);
  if (!model) throw new WorkflowError("Table not found.", 404);
  const policy = tablePolicyPreview({ ...config, models: [model] })[0];
  return { model: name, yaml: stringify(model.meta.workshape_security),
    roles: policy.roles, columns: model.columns.map((column) => column.name) };
}

export function tablePermissions(actor: Actor, name?: string) {
  const { yaml, revision, fileHash, fileChanged } = tableConfig(actor);
  const config = parseDbtConfig(yaml);
  const models = config.models.map((model) => model.name);
  const selected = name && models.includes(name) ? name : models[0];
  const history = db().prepare(`SELECT version.revision, version.saved_at AS savedAt, users.name AS savedBy
    FROM dbt_config_versions version LEFT JOIN users ON users.id = version.saved_by
    ORDER BY version.revision DESC LIMIT 12`).all() as { revision: number; savedAt: string; savedBy: string | null }[];
  return { models, selected: selected ? policyForTable(config, selected) : null, revision, fileHash, fileChanged,
    history: history.map((version) => ({ ...version })) };
}

const policyTarget = z.object({
  model: identifier,
  revision: z.number().int().nonnegative(),
  fileHash: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

const policyYaml = z.string().max(16_000);
const policyInput = policyTarget.extend({
  action: z.enum(["preview", "save", "grant", "restore"]),
  yaml: policyYaml,
  grant: z.object({ role, column: identifier, allowed: z.boolean() }).optional(),
  previousRevision: z.number().int().positive().optional(),
}).strict();

function policyConfigAtRevision(actor: Actor, { revision, fileHash }: z.infer<typeof policyTarget>) {
  const current = tableConfig(actor);
  if (current.fileChanged) throw new WorkflowError("Review the external schema changes in Table configuration first.", 409);
  if (revision !== current.revision || fileHash !== current.fileHash)
    throw new WorkflowError("Table configuration changed. Reload the page before editing permissions.", 409);
  return parseDbtConfig(current.yaml);
}

const inspectPolicyInput = policyTarget.extend({
  action: z.literal("inspect"),
  subjectId: z.uuid(),
  yaml: policyYaml.optional(),
}).strict();

export function tablePoliciesForInspection(actor: Actor, input: unknown) {
  requireOwner(actor);
  const parsed = inspectPolicyInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose an account and a valid table policy.", 400);
  const { model, subjectId, yaml, revision } = parsed.data;
  const config = policyConfigAtRevision(actor, parsed.data);
  const current = config.models.find(({ name }) => name === model);
  if (!current) throw new WorkflowError("Table not found.", 404);
  const candidate = yaml === undefined ? undefined : draftSecurityConfig(config, model, parseYaml(yaml, 16_000));
  return { subjectId, revision, current, proposed: candidate?.models.find(({ name }) => name === model) };
}

export function reviewTablePermission(actor: Actor, input: unknown) {
  requireOwner(actor);
  const parsed = policyInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose a table and provide valid permission YAML and revision.", 400);
  const { action, model, yaml, revision, fileHash, grant, previousRevision } = parsed.data;
  const config = policyConfigAtRevision(actor, parsed.data);
  let candidate: DbtConfig;
  if (action === "restore") {
    const version = previousRevision && db().prepare("SELECT yaml FROM dbt_config_versions WHERE revision = ?")
      .get(previousRevision) as { yaml: string } | undefined;
    if (!version) throw new WorkflowError("Schema revision not found.", 404);
    const previous = parseDbtConfig(version.yaml).models.find((item) => item.name === model);
    if (!previous) throw new WorkflowError("This table was not present in that schema revision.", 400);
    candidate = draftSecurityConfig(config, model, previous.meta.workshape_security);
  } else {
    candidate = draftSecurityConfig(config, model, parseYaml(yaml, 16_000));
    if (action === "grant") {
      candidate = parseDbtConfig(draftTableEditGrant(stringify(candidate), { ...grant, model }));
    }
  }
  if (action === "save") {
    saveTableConfig(actor, stringify(candidate), revision, fileHash);
    return { saved: tablePermissions(actor, model) };
  }
  return { proposed: policyForTable(candidate, model) };
}

export function saveTableConfig(actor: Actor, yaml: string, expectedRevision: number, expectedFileHash: string) {
  requireOwner(actor);
  const config = parseDbtConfig(yaml);
  const failedCheck = checkTablePolicies(config).find((entry) => !entry.passed);
  if (failedCheck) throw new WorkflowError(`Access policy needs attention: ${failedCheck.model}: ${failedCheck.check}.`, 400);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !/^[a-f0-9]{64}$/.test(expectedFileHash))
    throw new WorkflowError("Invalid revision or file state.", 400);
  let previousFile: string | null = null;
  let fileWritten = false;
  try { return transaction(() => {
    const row = db().prepare("SELECT revision FROM dbt_config WHERE id = 1").get() as { revision: number } | undefined;
    if ((row?.revision ?? 0) !== expectedRevision) throw new WorkflowError("Table configuration changed. Reload before saving.", 409);
    previousFile = readProjectYaml();
    if (fileHash(previousFile) !== expectedFileHash)
      throw new WorkflowError("The dbt YAML file changed on disk. Reload before saving.", 409);
    const revision = expectedRevision + 1;
    const savedAt = new Date().toISOString();
    const canonicalYaml = stringify(config);
    writeProjectYaml(canonicalYaml);
    fileWritten = true;
    db().prepare(`INSERT INTO dbt_config (id, yaml, revision, updated_by, updated_at) VALUES (1, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET yaml = excluded.yaml, revision = excluded.revision,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .run(canonicalYaml, revision, actor.id, savedAt);
    db().prepare("INSERT INTO dbt_config_versions (revision, yaml, saved_by, saved_at) VALUES (?, ?, ?, ?)")
      .run(revision, canonicalYaml, actor.id, savedAt);
    return { revision };
  }); }
  catch (error) { if (fileWritten && previousFile !== null) writeProjectYaml(previousFile); throw error; }
}

export type PolicyCheck = { model: string; check: string; passed: boolean };
export function checkTablePolicies(config: DbtConfig): PolicyCheck[] {
  const report: PolicyCheck[] = [];
  if (!config.models.length) return [{ model: "Configuration", check: "At least one model is configured", passed: false }];
  for (const item of config.models) {
    const policy = item.meta.workshape_security;
    for (const currentRole of roles) {
      const access = tableAccess(currentRole, item);
      for (const ownsRow of [true, false]) {
        const visible = access.canRead && (!access.rowColumn || ownsRow);
        report.push({ model: item.name, check: `${currentRole}: ${ownsRow ? "own" : "other"} row ${visible ? "visible" : "hidden"}`,
          passed: !visible || policy.read_roles.includes(currentRole) });
        const editable = visible && access.editableColumns.length > 0;
        report.push({ model: item.name, check: `${currentRole}: ${ownsRow ? "own" : "other"} row ${editable ? "editable" : "read-only"}`,
          passed: !editable || (access.canWrite && visible) });
      }
      report.push({ model: item.name, check: `${currentRole}: insert ${access.canInsert ? "own row" : "denied"}`,
        passed: !access.canInsert || (access.canRead && access.rowColumn === "requester_id") });
      for (const mask of policy.masks ?? []) {
        const clear = access.canRead && !access.masked.has(mask.column);
        report.push({ model: item.name, check: `${currentRole}: ${mask.column} ${!access.canRead ? "not readable" : clear ? "clear" : "masked"}`,
          passed: !clear || mask.clear_roles.includes(currentRole) });
      }
    }
    report.push({ model: item.name, check: "At least one role can read", passed: policy.read_roles.length > 0 });
    report.push({ model: item.name, check: "Employee and manager access has a row filter",
      passed: !policy.read_roles.some((entry) => entry === "employee" || entry === "manager") ||
        Boolean(policy.row_filter && policy.read_roles
          .filter((entry) => entry === "employee" || entry === "manager")
          .every((entry) => policy.row_filter?.roles.includes(entry))) });
  }
  return report;
}

export function runTablePolicyChecks(actor: Actor) {
  requireOwner(actor);
  const current = tableConfig(actor);
  if (current.fileChanged) throw new WorkflowError("The dbt YAML file changed on disk. Review and save it before running checks.", 409);
  const report = checkTablePolicies(parseDbtConfig(current.yaml));
  const passed = report.every((item) => item.passed);
  db().prepare("INSERT INTO dbt_config_runs (revision, actor_id, passed, report, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(current.revision, actor.id, Number(passed), JSON.stringify(report), new Date().toISOString());
  return { revision: current.revision, passed, report };
}
