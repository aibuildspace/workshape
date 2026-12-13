import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db } from "./db";
import { activeDbtConfig, dbtProjectDir, tableAccess, tablePoliciesForInspection, type DbtConfig } from "./dbt-config";
import { tableIdentifier, tablePageSizes } from "./table-view";
import { WorkflowError } from "./workflow";

const tableQuery = z.object({
  q: z.string().trim().max(100).default(""),
  sort: z.string().regex(tableIdentifier).optional(),
  direction: z.enum(["asc", "desc"]).default("asc"),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  size: z.coerce.number().refine((value) => tablePageSizes.some((size) => size === value)).default(100),
  rowId: z.string().min(1).max(100).optional(),
}).strict();
const listResult = z.object({ columns: z.array(z.string()), rows: z.array(z.object({
  values: z.array(z.unknown()), revision: z.number().int().nullable() })), count: z.number().int().nonnegative(), ownRowPresent: z.boolean() });
function permittedModel(actor: Actor, name: string) {
  if (typeof name !== "string" || !tableIdentifier.test(name)) throw new WorkflowError("Table not found.", 404);
  const { config, revision } = activeDbtConfig();
  const model = config.models.find((item) => item.name === name);
  if (!model) throw new WorkflowError("Table not found.", 404);
  const access = tableAccess(actor.role, model);
  if (!access.canRead) throw new WorkflowError("Table not found.", 404);
  return { model, access, revision };
}

export function availableTables(actor: Actor) {
  const { config } = activeDbtConfig();
  return config.models.filter((item) => tableAccess(actor.role, item).canRead)
    .map((item) => ({ name: item.name, description: item.description ?? "",
      editable: tableAccess(actor.role, item).editableColumns.length > 0 }));
}

export function tableChatContext(actor: Actor, name: string) {
  const { model, access } = permittedModel(actor, name);
  return {
    name: model.name,
    description: model.description ?? "",
    columns: model.columns.filter((item) => !access.masked.has(item.name))
      .map((item) => ({ name: item.name, description: item.description ?? "" })),
  };
}

export function localDbtDatabasePath() { return join(dbtProjectDir(), "data", "workshape.duckdb"); }

async function pythonCommand(input: Record<string, unknown>) {
  const project = dbtProjectDir();
  const script = join(project, "local_table.py");
  const database = localDbtDatabasePath();
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const child = spawn("python3", [script, database], { cwd: project,
      stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
    let output = "";
    let oversized = false;
    const timer = setTimeout(() => child.kill(), 12_000);
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > 6_000_000) { oversized = true; child.kill(); }
    });
    child.stderr.on("data", () => { /* Never log row content or SQL diagnostics. */ });
    child.on("error", () => { clearTimeout(timer); reject(new WorkflowError("Local table support is unavailable.", 503)); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (oversized || code !== 0) { reject(new WorkflowError("Could not read or change the local table.", 503)); return; }
      try { resolve(JSON.parse(output) as Record<string, unknown>); }
      catch { reject(new WorkflowError("The local table returned an invalid result.", 503)); }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

export async function initializeLocalTable() {
  await mkdir(join(dbtProjectDir(), "data"), { recursive: true });
  await pythonCommand({ action: "init" });
}

export async function missingLocalTableColumns(models: DbtConfig["models"]) {
  const result = await pythonCommand({ action: "check_columns", models: models.map(({ name, columns }) =>
    ({ name, columns: columns.map((column) => column.name) })) });
  return z.array(z.string()).parse(result.missing);
}

const inspectionCounts = z.object({ counts: z.array(z.object({
  visibleRows: z.number().int().nonnegative(), ownRowPresent: z.boolean(),
})).min(1).max(2) });

function accountAccessSummary(access: ReturnType<typeof tableAccess>, counts?: z.infer<typeof inspectionCounts>["counts"][number]) {
  return {
    canRead: access.canRead,
    rowColumn: access.canRead ? access.rowColumn : null,
    visibleRows: access.canRead ? counts?.visibleRows ?? null : 0,
    maskedColumns: access.canRead ? [...access.masked].sort() : [],
    editableColumns: access.editableColumns,
    insert: !access.canInsert ? "denied" : !counts ? "eligible" : counts.ownRowPresent ? "row-exists" : "allowed",
  } as const;
}

export async function inspectTableAccess(actor: Actor, input: unknown) {
  const { subjectId, revision, current, proposed } = tablePoliciesForInspection(actor, input);
  const subject = accountById(subjectId);
  if (!subject) throw new WorkflowError("Choose an existing account.", 404);

  const savedAccess = tableAccess(subject.role, current);
  const draftAccess = proposed && tableAccess(subject.role, proposed);
  const policies = draftAccess ? [savedAccess, draftAccess] : [savedAccess];
  let counts: z.infer<typeof inspectionCounts>["counts"] | undefined;
  let rowCheck: "complete" | "not-built" | "unavailable" = "complete";
  if (policies.some((entry) => entry.canRead)) {
    if (!existsSync(localDbtDatabasePath())) {
      rowCheck = "not-built";
    } else {
      try {
        const result = await pythonCommand({ action: "inspect", model: current.name, actor_id: subject.id,
          policies: policies.map((access) => ({
            can_read: access.canRead, row_column: access.rowColumn, check_own_row: access.canInsert,
          })) });
        const parsed = inspectionCounts.safeParse(result);
        if (parsed.success && parsed.data.counts.length === policies.length) counts = parsed.data.counts;
        else rowCheck = result.error === "not_built" ? "not-built" : "unavailable";
      } catch (error) {
        if (!(error instanceof WorkflowError) || error.status !== 503) throw error;
        rowCheck = "unavailable";
      }
    }
  }
  return { account: { name: subject.name, role: subject.role }, revision, rowCheck,
    current: accountAccessSummary(savedAccess, counts?.[0]),
    proposed: draftAccess ? accountAccessSummary(draftAccess, counts?.[1]) : null };
}

export async function readTableRows(actor: Actor, name: string, query: unknown = {}) {
  const { model, access, revision } = permittedModel(actor, name);
  const parsed = tableQuery.safeParse(query);
  if (!parsed.success) throw new WorkflowError("Enter a valid table search, sort, or page number.", 400);
  const { q, sort, direction, page, size: pageSize, rowId } = parsed.data;
  const columns = model.columns.map((item) => item.name);
  if (sort && (!columns.includes(sort) || access.masked.has(sort)))
    throw new WorkflowError("Choose an unmasked column on this table to sort by.", 400);
  if (rowId && (model.name !== "policy_fixture" || !columns.includes("requester_id") || access.masked.has("requester_id")))
    throw new WorkflowError("This row cannot be opened by ID.", 404);
  if (!existsSync(localDbtDatabasePath()))
    throw new WorkflowError("Run dbt build to create the local table first.", 409);
  const raw = await pythonCommand({ action: "list", model: model.name, columns, masked: [...access.masked],
    row_column: access.rowColumn, actor_id: actor.id, check_own_row: access.canInsert,
    row_id: rowId, query: q, sort, descending: direction === "desc", page_size: pageSize, offset: (page - 1) * pageSize });
  if (raw.error === "not_built") throw new WorkflowError("Run dbt build to create the local table first.", 409);
  if (raw.error === "columns_changed")
    throw new WorkflowError("Review the local model's SQL and YAML, then run dbt build to match the configured columns.", 409);
  const result = listResult.safeParse(raw);
  if (!result.success) throw new WorkflowError("The local table returned an invalid result.", 503);
  const { ownRowPresent, ...rows } = result.data;
  return { model: model.name, revision, ...rows, page, pageSize, truncated: page * pageSize < rows.count,
    editableColumns: access.editableColumns,
    maskedColumns: [...access.masked],
    canCreate: access.canInsert && !ownRowPresent };
}

export async function updateTableCell(actor: Actor, input: { model: string; rowId: string; column: string;
  value: string; rowRevision: number }) {
  const { access } = permittedModel(actor, input.model);
  if (!access.editableColumns.includes(input.column) || typeof input.value !== "string" || input.value.length > 500 ||
      typeof input.rowId !== "string" || input.rowId.length > 100 || !Number.isSafeInteger(input.rowRevision) || input.rowRevision < 1)
    throw new WorkflowError("This cell cannot be edited.", 403);
  if (access.rowColumn && input.rowId !== actor.id) throw new WorkflowError("This row cannot be edited.", 403);
  const result = await pythonCommand({ action: "update", row_id: input.rowId, column: input.column,
    value: input.value, revision: input.rowRevision });
  if (result.error === "stale") throw new WorkflowError("This row changed. Reload the table before saving.", 409);
  if (result.error === "missing") throw new WorkflowError("This row is unavailable.", 404);
  if (result.ok !== true) throw new WorkflowError("The cell could not be saved.", 503);
  db().prepare("INSERT INTO dbt_table_events (model_name, row_id, column_name, action, actor_id, created_at) VALUES (?, ?, ?, 'updated', ?, ?)")
    .run(input.model, input.rowId, input.column, actor.id, new Date().toISOString());
  return { rowRevision: result.revision };
}

export async function createOwnTableRow(actor: Actor, modelName: string) {
  const { access } = permittedModel(actor, modelName);
  if (!access.canInsert)
    throw new WorkflowError("You cannot add a row to this table.", 403);
  const result = await pythonCommand({ action: "create", actor_id: actor.id });
  if (result.error === "exists") throw new WorkflowError("Your row already exists.", 409);
  if (result.ok !== true) throw new WorkflowError("Could not add the row.", 503);
  db().prepare("INSERT INTO dbt_table_events (model_name, row_id, column_name, action, actor_id, created_at) VALUES (?, ?, NULL, 'created', ?, ?)")
    .run(modelName, actor.id, actor.id, new Date().toISOString());
  return { created: true };
}
