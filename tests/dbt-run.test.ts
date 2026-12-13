import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { draftTableEditGrant, reviewTablePermission, saveTableConfig, tableConfig, tablePermissions } from "../src/lib/dbt-config";
import { runLocalDbtBuild } from "../src/lib/dbt-run";
import { availableTables, createOwnTableRow, inspectTableAccess, readTableRows, tableChatContext, updateTableCell } from "../src/lib/dbt-tables";
import { db } from "../src/lib/db";

process.env.WORKSHAPE_DB = ":memory:";
const projectDir = mkdtempSync(join(tmpdir(), "workshape-dbt-run-test-"));
for (const path of ["dbt_project.yml", "profiles.yml", "local_table.py"])
  copyFileSync(resolve("dbt", path), join(projectDir, path));
for (const path of ["models", "seeds", "tests"])
  cpSync(resolve("dbt", path), join(projectDir, path), { recursive: true });
process.env.WORKSHAPE_DBT_PROJECT_DIR = projectDir;

test("only the owner can build the local dbt fixture and see the result", async (context) => {
  context.after(() => rmSync(projectDir, { recursive: true, force: true }));
  const password = "Synthetic password only 123";
  createAccount({ email: "owner@dbt-run.invalid", name: "Owner", role: "function_owner", password });
  createAccount({ email: "member@dbt-run.invalid", name: "Member", role: "employee", password });
  createAccount({ email: "manager@dbt-run.invalid", name: "Manager", role: "manager", password });
  const owner = accountByEmail("owner@dbt-run.invalid")!;
  const member = accountByEmail("member@dbt-run.invalid")!;
  const manager = accountByEmail("manager@dbt-run.invalid")!;
  await context.test("table chat uses readable metadata before a warehouse build", () => {
    const metadata = tableChatContext(member, "policy_fixture");
    assert.deepEqual(metadata, {
      name: "policy_fixture",
      description: "Synthetic rows for local dbt and access-policy checks.",
      columns: [
        { name: "requester_id", description: "" },
        { name: "notes", description: "Editable note on the synthetic source row." },
      ],
    });
    assert.ok(tableChatContext(owner, "policy_fixture").columns.some(({ name }) => name === "answer"));
    assert.ok(tableChatContext(owner, "gl_journal_lines").columns.some(({ name }) => name === "debit_cents"));
    assert.throws(() => tableChatContext(member, "gl_journal_lines"), /not found/);
    assert.throws(() => tableChatContext(manager, "policy_fixture"), /not found/);
    assert.throws(() => tableChatContext(member, "missing_table"), /not found/);
  });
  const beforeBuild = tablePermissions(owner, "policy_fixture");
  const inspect = { action: "inspect", model: "policy_fixture", revision: beforeBuild.revision,
    fileHash: beforeBuild.fileHash, subjectId: member.id };
  assert.equal((await inspectTableAccess(owner, inspect)).rowCheck, "not-built");
  assert.equal((await inspectTableAccess(owner, inspect)).current.insert, "eligible");
  await assert.rejects(() => inspectTableAccess(member, inspect), /unavailable/);
  await assert.rejects(() => inspectTableAccess(owner, { ...inspect, role: "function_owner" }), /valid table policy/);
  await assert.rejects(() => runLocalDbtBuild(member), /unavailable/);
  const result = await runLocalDbtBuild(owner);
  assert.ok(["passed", "unavailable"].includes(result.status), result.message);
  assert.equal(tableConfig(owner).lastBuild?.revision, result.revision);
  if (result.status === "passed") {
    assert.equal(result.resources.some((item) => item.name === "policy_fixture" && item.status === "success"), true);
    assert.equal(result.resources.some((item) => item.name === "not_null_policy_fixture_answer" && item.status === "pass"), true);
    for (const name of ["gl_journals_balance", "gl_journal_lines_valid"])
      assert.equal(result.resources.some((item) => item.name === name && item.status === "pass"), true);
    const journalLines = await readTableRows(owner, "gl_journal_lines");
    assert.equal(journalLines.count, 17);
    const december = await readTableRows(owner, "gl_journal_lines", { q: "2026-12", sort: "posting_date", direction: "desc" });
    assert.equal(december.count, 6);
    assert.equal(december.rows[0].values[december.columns.indexOf("posting_date")], "2026-12-10");
    assert.equal((await readTableRows(owner, "gl_journal_lines", { q: "rent expense" })).count, 2);
    assert.deepEqual(journalLines.editableColumns, []);
    assert.equal(journalLines.canCreate, false);
    await assert.rejects(() => readTableRows(member, "gl_journal_lines"), /not found/);
    assert.deepEqual(availableTables(manager), []);
    await assert.rejects(() => readTableRows(manager, "policy_fixture"), /not found/);
    await assert.rejects(() => updateTableCell(manager, { model: "policy_fixture", rowId: "employee_one",
      column: "notes", value: "denied", rowRevision: 1 }), /not found/);
    await assert.rejects(() => createOwnTableRow(manager, "policy_fixture"), /not found/);
    const initial = await readTableRows(member, "policy_fixture");
    assert.equal(initial.rows.length, 0);
    assert.deepEqual(initial.editableColumns, ["notes"]);
    const writer = spawn("python3", ["-c", `import duckdb, sys, time
with duckdb.connect(sys.argv[1]):
    print('locked', flush=True)
    time.sleep(1.4)
`, join(projectDir, "data", "workshape.duckdb")], { stdio: ["ignore", "pipe", "ignore"] });
    const exit = once(writer, "close");
    await Promise.race([once(writer.stdout, "data"), exit.then(() => assert.fail("The fixture writer did not acquire the lock."))]);
    const overlapping = await readTableRows(member, "policy_fixture");
    assert.equal(overlapping.count, 0);
    assert.equal((await exit)[0], 0);
    const permissions = tablePermissions(owner, "policy_fixture");
    const edit = { model: "policy_fixture", revision: permissions.revision, fileHash: permissions.fileHash,
      yaml: permissions.selected!.yaml + "\ninsert_roles: []\n" };
    assert.throws(() => tablePermissions(member), /unavailable/);
    assert.throws(() => reviewTablePermission(member, { ...edit, action: "save" }), /unavailable/);
    const proposed = reviewTablePermission(owner, { ...edit, action: "preview" }).proposed;
    assert.equal(proposed?.roles.find((access) => access.role === "employee")?.canCreate, false);
    const comparison = await inspectTableAccess(owner, { ...inspect, yaml: edit.yaml });
    assert.equal(comparison.account.role, member.role);
    assert.deepEqual(comparison.current, { canRead: true, rowColumn: "requester_id", visibleRows: 0,
      maskedColumns: ["answer"], editableColumns: ["notes"], insert: "allowed" });
    assert.deepEqual(comparison.proposed, { ...comparison.current, insert: "denied" });
    assert.equal((await readTableRows(member, "policy_fixture")).canCreate, true);
    const revised = reviewTablePermission(owner, { ...edit, action: "save" }).saved!;
    assert.deepEqual(revised.history[0], {
      revision: revised.revision, savedAt: revised.history[0].savedAt, savedBy: owner.name,
    });
    assert.equal((await readTableRows(member, "policy_fixture")).canCreate, false);
    await assert.rejects(() => createOwnTableRow(member, "policy_fixture"), /cannot add/);
    assert.throws(() => reviewTablePermission(owner, { ...edit, action: "save" }), /configuration changed/);
    await assert.rejects(() => inspectTableAccess(owner, inspect), /configuration changed/);
    const restored = reviewTablePermission(owner, { ...edit, action: "save", yaml: permissions.selected!.yaml,
      revision: revised.revision, fileHash: revised.fileHash }).saved!;
    const rollback = reviewTablePermission(owner, { ...edit, action: "restore",
      revision: restored.revision, fileHash: restored.fileHash, previousRevision: revised.revision }).proposed;
    assert.equal(rollback?.roles.find((access) => access.role === "employee")?.canCreate, false);
    await createOwnTableRow(member, "policy_fixture");
    const own = await readTableRows(member, "policy_fixture");
    assert.equal(own.rows.length, 1);
    assert.equal(own.canCreate, false);
    assert.equal(own.rows[0].values[0], member.id);
    assert.equal(own.rows[0].values[1], null);
    const ownAccess = await inspectTableAccess(owner, { ...inspect, revision: restored.revision, fileHash: restored.fileHash,
      yaml: "read_roles: [function_owner]\n" });
    assert.equal(ownAccess.current.visibleRows, own.rows.length);
    assert.equal(ownAccess.current.insert, "row-exists");
    assert.deepEqual(ownAccess.proposed, { canRead: false, rowColumn: null, visibleRows: 0,
      maskedColumns: [], editableColumns: [], insert: "denied" });
    assert.equal((await inspectTableAccess(owner, { ...inspect, revision: restored.revision, fileHash: restored.fileHash,
      subjectId: owner.id })).current.visibleRows, 3);
    await assert.rejects(() => updateTableCell(member, { model: "policy_fixture", rowId: member.id,
      column: "answer", value: "private", rowRevision: 1 }), /cannot be edited/);
    await assert.rejects(() => updateTableCell(member, { model: "policy_fixture", rowId: "employee_one",
      column: "notes", value: "wrong row", rowRevision: 1 }), /cannot be edited/);
    await updateTableCell(member, { model: "policy_fixture", rowId: member.id,
      column: "notes", value: "My note", rowRevision: 1 });
    await assert.rejects(() => updateTableCell(member, { model: "policy_fixture", rowId: member.id,
      column: "notes", value: "stale", rowRevision: 1 }), /changed/);
    assert.equal((await readTableRows(member, "policy_fixture")).rows[0].values[2], "My note");
    assert.equal((await readTableRows(member, "policy_fixture", { q: "my NOte" })).rows.length, 1);
    const hiddenAnswer = await readTableRows(member, "policy_fixture", { q: "new entry" });
    assert.deepEqual(hiddenAnswer.rows, []);
    assert.equal(hiddenAnswer.count, 0);
    assert.equal(hiddenAnswer.canCreate, false);
    const latest = await readTableRows(member, "policy_fixture", { rowId: member.id });
    assert.equal(latest.count, 1);
    assert.deepEqual(latest.rows[0].values, [member.id, null, "My note"]);
    const outsideScope = await readTableRows(member, "policy_fixture", { rowId: "employee_one" });
    assert.deepEqual(outsideScope.rows, []);
    assert.equal(outsideScope.count, 0);
    assert.deepEqual((await readTableRows(member, "policy_fixture", { q: "Synthetic note one" })).rows, []);
    await assert.rejects(() => readTableRows(member, "policy_fixture", { sort: "answer" }), /unmasked/);
    await assert.rejects(() => readTableRows(owner, "policy_fixture", { page: 0 }), /valid table search/);
    assert.equal((await readTableRows(owner, "policy_fixture")).rows.length, 3);
    const event = db().prepare("SELECT action, column_name FROM dbt_table_events ORDER BY id DESC LIMIT 1")
      .get() as { action: string; column_name: string };
    assert.equal(event.action, "updated");
    assert.equal(event.column_name, "notes");
    const current = tableConfig(owner);
    const restricted = draftTableEditGrant(current.yaml,
      { model: "policy_fixture", role: "employee", column: "notes", allowed: false });
    saveTableConfig(owner, restricted, current.revision, current.fileHash);
    assert.equal(availableTables(member)[0].editable, false);
    assert.deepEqual((await readTableRows(member, "policy_fixture")).editableColumns, []);
    await assert.rejects(() => updateTableCell(member, { model: "policy_fixture", rowId: member.id,
      column: "notes", value: "denied", rowRevision: 2 }), /cannot be edited/);
    assert.deepEqual((await readTableRows(owner, "policy_fixture")).editableColumns, ["answer", "notes"]);

    execFileSync("python3", ["-c", `import duckdb, sys
with duckdb.connect(sys.argv[1]) as connection:
    connection.executemany("INSERT INTO main.policy_rows VALUES (?, 'answer', ?, 1)",
        [(f'page_fixture_{number:03}', 'late page marker' if number == 104 else 'same note') for number in range(105)])
`, join(projectDir, "data", "workshape.duckdb")]);
    const first = await readTableRows(owner, "policy_fixture", { sort: "notes" });
    const second = await readTableRows(owner, "policy_fixture", { sort: "notes", page: 2 });
    assert.equal(first.rows.length, 100);
    assert.equal(first.count, 108);
    assert.equal(first.truncated, true);
    assert.equal(second.rows.length, 8);
    assert.equal(second.count, 108);
    assert.equal(second.truncated, false);
    assert.equal(new Set([...first.rows, ...second.rows].map((row) => row.values[0])).size, 108);
    const marker = await readTableRows(owner, "policy_fixture", { q: "LATE PAGE MARKER" });
    assert.deepEqual(marker.rows.map((row) => row.values[0]), ["page_fixture_104"]);
    assert.equal(marker.count, 1);
    const smallerPage = await readTableRows(owner, "policy_fixture", { page: 5, size: 25 });
    assert.equal(smallerPage.rows.length, 8);
    assert.equal(smallerPage.count, 108);
    assert.equal(smallerPage.truncated, false);
    await assert.rejects(() => readTableRows(owner, "policy_fixture", { size: 101 }), /valid table search/);
    assert.equal((await readTableRows(owner, "policy_fixture", { sort: "requester_id", direction: "desc" }))
      .rows[0].values[0], "page_fixture_104");

    await context.test("build reports columns that were only added to YAML", async () => {
      const savedConfig = tableConfig(owner);
      const proposedYaml = savedConfig.yaml.replace("      - name: credit_cents\n",
        "      - name: proposed_amount\n      - name: credit_cents\n");
      assert.notEqual(proposedYaml, savedConfig.yaml);
      saveTableConfig(owner, proposedYaml, savedConfig.revision, savedConfig.fileHash);
      const failed = await runLocalDbtBuild(owner);
      assert.equal(failed.status, "failed");
      assert.ok(failed.resources.some(({ name, status }) => name === "gl_journal_lines.proposed_amount" && status === "fail"));
      await assert.rejects(() => readTableRows(owner, "gl_journal_lines"), /Review the local model's SQL and YAML/);
      const reviewed = tableConfig(owner);
      saveTableConfig(owner, savedConfig.yaml, reviewed.revision, reviewed.fileHash);
      assert.equal((await runLocalDbtBuild(owner)).status, "passed");
      assert.equal((await readTableRows(owner, "gl_journal_lines")).count, 17);
      assert.equal((await readTableRows(owner, "policy_fixture")).count, 108);
    });
  }
  const schemaPath = join(projectDir, "models", "schema.yml");
  const original = readFileSync(schemaPath, "utf8");
  const widened = original.replace("          - function_owner\n        write_roles:",
    "          - function_owner\n          - manager\n        write_roles:");
  assert.notEqual(widened, original);
  writeFileSync(schemaPath, widened);
  assert.throws(() => availableTables(manager), /changed on disk/);
  await assert.rejects(() => readTableRows(manager, "policy_fixture"), /changed on disk/);
});
