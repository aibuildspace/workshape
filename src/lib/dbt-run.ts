import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseDocument } from "yaml";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db } from "./db";
import { checkTablePolicies, dbtProjectDir, parseDbtConfig, tableConfig } from "./dbt-config";
import { WorkflowError } from "./workflow";
import { initializeLocalTable, missingLocalTableColumns } from "./dbt-tables";

const execFileAsync = promisify(execFile);
const localProfile = z.object({ workshape: z.object({ target: z.literal("local"), outputs: z.object({
  local: z.object({ type: z.literal("duckdb"), path: z.literal("./data/workshape.duckdb"), schema: z.literal("main"),
    threads: z.literal(1) }).strict(),
}).strict() }).strict() }).strict();
const resultStatus = z.enum(["success", "pass", "warn", "fail", "error", "skipped", "no-op"]);
const dbtResults = z.object({ results: z.array(z.object({ unique_id: z.string(), status: resultStatus })) });
export type DbtBuildResult = { status: "passed" | "failed" | "unavailable" | "blocked";
  message: string; resources: Array<{ name: string; status: string }> };

function recordBuild(actor: Actor, revision: number, result: DbtBuildResult) {
  const createdAt = new Date().toISOString();
  db().prepare("INSERT INTO dbt_build_runs (revision, actor_id, status, results, created_at) VALUES (?, ?, ?, ?, ?)")
    .run(revision, actor.id, result.status, JSON.stringify(result), createdAt);
  return { revision, ...result, createdAt };
}

export async function runLocalDbtBuild(actor: Actor) {
  if (actor.role !== "function_owner") throw new WorkflowError("Table configuration is unavailable.", 404);
  const current = tableConfig(actor);
  if (current.fileChanged) throw new WorkflowError("The dbt YAML file changed on disk. Review and save it before running dbt.", 409);
  const config = parseDbtConfig(current.yaml);
  const projectDir = dbtProjectDir();
  if (!config.models.length) return recordBuild(actor, current.revision,
    { status: "blocked", message: "Add a model before running dbt.", resources: [] });
  const failingPolicies = checkTablePolicies(config).filter((item) => !item.passed);
  if (failingPolicies.length) return recordBuild(actor, current.revision,
    { status: "blocked", message: "Resolve the failing access-policy checks before running dbt.", resources: [] });
  const missing = config.models.filter((model) => !existsSync(join(projectDir, "models", `${model.name}.sql`)));
  if (missing.length) return recordBuild(actor, current.revision,
    { status: "blocked", message: `Add a reviewed SQL model file for: ${missing.map((item) => item.name).join(", ")}.`, resources: [] });
  try {
    const profile = parseDocument(readFileSync(join(projectDir, "profiles.yml"), "utf8"), { strict: true });
    if (profile.errors.length || !localProfile.safeParse(profile.toJS()).success)
      return recordBuild(actor, current.revision, { status: "blocked",
      message: "The local dbt profile must use the bundled local DuckDB target.", resources: [] });
  } catch { return recordBuild(actor, current.revision, { status: "blocked",
    message: "The local dbt profile is missing or invalid.", resources: [] }); }
  try { await initializeLocalTable(); }
  catch { return recordBuild(actor, current.revision, { status: "unavailable",
    message: "Could not initialize the local DuckDB source table. Check the Python DuckDB installation.", resources: [] }); }

  const temporary = mkdtempSync(join(tmpdir(), "workshape-dbt-build-"));
  const targetPath = join(temporary, "target");
  const logPath = join(temporary, "logs");
  let invocationFailed = false;
  let unavailable = false;
  try {
    await execFileAsync("dbt", ["build", "--project-dir", projectDir, "--profiles-dir", projectDir,
      "--target-path", targetPath, "--log-path", logPath, "--no-use-colors"],
      { cwd: projectDir, timeout: 60_000, maxBuffer: 1_000_000 });
  } catch (error) {
    invocationFailed = true;
    unavailable = (error as NodeJS.ErrnoException).code === "ENOENT";
  }
  try {
    if (unavailable) return recordBuild(actor, current.revision, { status: "unavailable",
      message: "dbt is not installed on this server. Install dbt-core and dbt-duckdb, then rerun.", resources: [] });
    let resources: DbtBuildResult["resources"] = [];
    try {
      const artifact = dbtResults.parse(JSON.parse(readFileSync(join(targetPath, "run_results.json"), "utf8")));
      resources = artifact.results.map((item) => {
        const parts = item.unique_id.split(".");
        return { name: (parts[0] === "test" && parts.length >= 4 ? parts.at(-2) : parts.at(-1)) ?? "resource",
          status: item.status };
      });
    } catch { /* A parse or profile failure may not produce run_results.json. */ }
    const passed = !invocationFailed && resources.length > 0 && resources.every((item) => ["success", "pass"].includes(item.status));
    const missingColumns = passed ? await missingLocalTableColumns(config.models).catch(() => null) : [];
    if (tableConfig(actor).fileHash !== current.fileHash)
      return recordBuild(actor, current.revision, { status: "blocked",
        message: "The dbt YAML file changed during the run. Review it and rerun dbt.", resources: [] });
    if (missingColumns === null) return recordBuild(actor, current.revision, { status: "unavailable",
      message: "dbt ran, but Workshape could not verify the built columns. Retry the build.", resources });
    if (missingColumns.length) return recordBuild(actor, current.revision, { status: "failed",
      message: "Review the SQL and YAML for the missing tables or columns, then rerun dbt.",
      resources: [...resources, ...missingColumns.map((name) => ({ name, status: "fail" }))] });
    return recordBuild(actor, current.revision, { status: passed ? "passed" : "failed",
      message: passed ? `${resources.length} dbt resources built and tested on synthetic DuckDB data.` :
        "dbt build failed. Run the same command locally for detailed diagnostics.", resources });
  } finally { rmSync(temporary, { recursive: true, force: true }); }
}
