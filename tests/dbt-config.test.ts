import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { stringify } from "yaml";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { checkTablePolicies, dbtModelDraftSchema, dbtModelSuggestionSchema, dbtSecuritySuggestionSchema,
  draftModelConfig, draftSecurityConfig, draftTableEditGrant, parseDbtConfig,
  runTablePolicyChecks, saveTableConfig, tableAccess, tableConfig, tablePolicyPreview } from "../src/lib/dbt-config";

process.env.WORKSHAPE_DB = ":memory:";
const projectDir = mkdtempSync(join(tmpdir(), "workshape-dbt-config-test-"));
mkdirSync(join(projectDir, "models"));
writeFileSync(join(projectDir, "models", "schema.yml"), "version: 2\nmodels: []\n");
process.env.WORKSHAPE_DBT_PROJECT_DIR = projectDir;

const fixture = { version: 2, models: [{ name: "employee_cases", columns: [
  { name: "requester_id", data_tests: ["not_null"] }, { name: "answer", data_tests: [] }],
  meta: { workshape_security: { read_roles: ["employee", "function_owner"],
    row_filter: { column: "requester_id", match: "actor_id", roles: ["employee"] },
    masks: [{ column: "answer", clear_roles: ["function_owner"] }] } } }] };

test("table YAML is owner-only, versioned, and detects unsafe access metadata", () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "owner@dbt-fixture.invalid", name: "Owner", role: "function_owner", password });
  createAccount({ email: "member@dbt-fixture.invalid", name: "Member", role: "employee", password });
  const owner = accountByEmail("owner@dbt-fixture.invalid")!;
  const member = accountByEmail("member@dbt-fixture.invalid")!;
  const yaml = stringify(fixture);
  const first = tableConfig(owner);
  assert.throws(() => tableConfig(member), /unavailable/);
  assert.throws(() => saveTableConfig(member, yaml, 0, first.fileHash), /unavailable/);
  assert.throws(() => runTablePolicyChecks(member), /unavailable/);
  assert.equal(saveTableConfig(owner, yaml, 0, first.fileHash).revision, 1);
  assert.match(readFileSync(join(projectDir, "models", "schema.yml"), "utf8"), /employee_cases/);
  assert.throws(() => saveTableConfig(owner, yaml, 0, first.fileHash), /changed/);
  const run = runTablePolicyChecks(owner);
  assert.equal(run.passed, true);
  assert.equal(run.report.some((entry) => entry.check === "employee: other row hidden"), true);
  assert.equal(run.report.some((entry) => entry.check === "employee: answer masked"), true);
  assert.equal(run.report.some((entry) => entry.check === "function_owner: answer clear"), true);
  assert.equal(checkTablePolicies(parseDbtConfig("version: 2\nmodels: []\n"))[0].passed, false);
  const access = tablePolicyPreview(parseDbtConfig(yaml))[0];
  assert.equal(access.roles.find((entry) => entry.role === "employee")?.scope, "own rows");
  assert.equal(access.roles.find((entry) => entry.role === "manager")?.scope, "none");
  assert.deepEqual(tableAccess("employee", parseDbtConfig(yaml).models[0]).editableColumns, []);
  assert.match(tableConfig(owner).yaml, /employee_cases/);
  assert.equal(tableConfig(owner).lastRun?.revision, 1);
  const noFilter = structuredClone(fixture);
  delete (noFilter.models[0].meta.workshape_security as { row_filter?: unknown }).row_filter;
  assert.equal(checkTablePolicies(parseDbtConfig(stringify(noFilter))).some((entry) => !entry.passed), true);
  assert.throws(() => saveTableConfig(owner, stringify(noFilter), 1, tableConfig(owner).fileHash), /Access policy needs attention/);
  const missingColumn = structuredClone(fixture);
  missingColumn.models[0].meta.workshape_security.row_filter.column = "unknown";
  assert.throws(() => parseDbtConfig(stringify(missingColumn)), /missing/);
  const maskedEdit = structuredClone(fixture);
  maskedEdit.models[0].name = "policy_fixture";
  (maskedEdit.models[0].meta.workshape_security as Record<string, unknown>).write_roles = ["employee"];
  (maskedEdit.models[0].meta.workshape_security as Record<string, unknown>).edit_columns =
    [{ column: "answer", roles: ["employee"] }];
  assert.throws(() => parseDbtConfig(stringify(maskedEdit)), /masked role cannot edit/);
  const unsupportedEdit = structuredClone(fixture);
  unsupportedEdit.models[0].name = "policy_fixture";
  (unsupportedEdit.models[0].meta.workshape_security as Record<string, unknown>).write_roles = ["employee"];
  (unsupportedEdit.models[0].meta.workshape_security as Record<string, unknown>).edit_columns =
    [{ column: "requester_id", roles: ["employee"] }];
  assert.throws(() => parseDbtConfig(stringify(unsupportedEdit)), /Cell editing is unsupported/);
  assert.throws(() => parseDbtConfig("version: 2\nversion: 2\nmodels: []"), /unique/i);
  assert.throws(() => parseDbtConfig("version: 2\nmodels: []\nsecret_sql: select * from users"), /Invalid table configuration/);
  const savedHash = tableConfig(owner).fileHash;
  writeFileSync(join(projectDir, "models", "schema.yml"), "version: 2\nmodels: []\n");
  assert.equal(tableConfig(owner).fileChanged, true);
  assert.throws(() => runTablePolicyChecks(owner), /changed on disk/);
  assert.throws(() => saveTableConfig(owner, yaml, 1, savedHash), /changed on disk/);
  rmSync(projectDir, { recursive: true, force: true });
});

test("permission controls and AI drafts stay scoped to the requested policy", () => {
  const current = parseDbtConfig(readFileSync(resolve("dbt/models/schema.yml"), "utf8"));
  const policy = current.models[0].meta.workshape_security;
  const narrowed = parseDbtConfig(draftTableEditGrant(stringify(current),
    { model: "policy_fixture", role: "employee", column: "notes", allowed: false }));
  assert.deepEqual(tableAccess("employee", narrowed.models[0]).editableColumns, []);
  assert.deepEqual(tableAccess("function_owner", narrowed.models[0]).editableColumns, ["answer", "notes"]);
  const restored = parseDbtConfig(draftTableEditGrant(stringify(narrowed),
    { model: "policy_fixture", role: "employee", column: "notes", allowed: true }));
  assert.deepEqual(tableAccess("employee", restored.models[0]).editableColumns, ["notes"]);
  assert.throws(() => draftTableEditGrant(stringify(current),
    { model: "policy_fixture", role: "employee", column: "answer", allowed: true }), /unmasked/);
  assert.throws(() => draftTableEditGrant(stringify(current),
    { model: "policy_fixture", role: "manager", column: "notes", allowed: true }), /write access/);

  assert.equal(dbtModelDraftSchema.safeParse({ version: 2, models: [current.models[0]] }).success, false);
  const widerModelProposal = dbtModelDraftSchema.parse({ version: 2, models: [
    { name: current.models[0].name, description: "Updated metadata", columns: current.models[0].columns },
    { name: "new_model", columns: [{ name: "id" }] },
  ] });
  const modelDraft = draftModelConfig(current, widerModelProposal);
  assert.equal(modelDraft.models[0].description, "Updated metadata");
  assert.deepEqual(modelDraft.models[0].meta.workshape_security, policy);
  assert.deepEqual(modelDraft.models.find((item) => item.name === "new_model")?.meta.workshape_security,
    { read_roles: ["function_owner"], write_roles: [] });
  assert.deepEqual(draftModelConfig(current, { version: 2, models: [] }).models[0], current.models[0]);
  const [fixtureModel, ...otherModels] = current.models;
  const [requester, answer, notes] = fixtureModel.columns;
  const partial = draftModelConfig(current, { version: 2, models: [{ name: fixtureModel.name,
    columns: [{ name: requester.name, description: "Caller reference." }, { name: answer.name, data_tests: [] }] }] });
  assert.deepEqual(partial.models, [{ ...fixtureModel, columns: [
    { ...requester, description: "Caller reference." }, { ...answer, data_tests: [] }, notes,
  ] }, ...otherModels]);

  const policyDraft = draftSecurityConfig(current, "policy_fixture", {
    ...policy, read_roles: ["employee", "hr", "function_owner"] });
  assert.equal(tableAccess("hr", policyDraft.models[0]).canRead, true);
  assert.deepEqual(policyDraft.models[0].columns, current.models[0].columns);
  assert.throws(() => draftSecurityConfig(current, "policy_fixture", {
    ...policy, row_filter: undefined }), /row filter/);
});

test("AI table drafts use required nullable fields and preserve empty access grants", () => {
  const draft = { version: 2, models: [{ name: "gl_example", description: null,
    columns: [{ name: "id", description: null, data_tests: null }] }] };
  const parsed = dbtModelSuggestionSchema.parse(draft);
  assert.deepEqual(JSON.parse(JSON.stringify(parsed)), { version: 2, models: [{ name: "gl_example",
    columns: [{ name: "id" }] }] });
  assert.equal(dbtModelSuggestionSchema.safeParse({ ...draft, models: [{ name: "gl_example",
    columns: draft.models[0].columns }] }).success, false);
  assert.deepEqual(dbtModelSuggestionSchema.parse({ version: 2, models: [
    { name: "gl_example", description: "Example journal.", columns: null },
  ] }).models[0].columns, []);

  const policy = { read_roles: ["function_owner"], insert_roles: [], write_roles: null,
    row_filter: null, masks: null, edit_columns: null };
  assert.deepEqual(dbtSecuritySuggestionSchema.parse(policy), { read_roles: ["function_owner"], insert_roles: [] });
  assert.equal(dbtSecuritySuggestionSchema.safeParse({ ...policy, insert_roles: undefined }).success, false);
});
