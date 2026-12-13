import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { stringify } from "yaml";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { approveWorkspaceTemplate, setDepartmentTool } from "../src/lib/module-setup";
import { compileToolCatalog } from "../src/lib/tool-manifest-compiler";
import { parseManifestYaml, parseToolManifest } from "../src/lib/tool-manifest-yaml";
import { validateToolManifest } from "../src/lib/tool-manifest-schema";
import { installationManifest, libraryToolManifest, toolManifestEntries, toolManifests } from "../src/lib/tool-manifests";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { workspaceTemplates } from "../src/lib/workspace-templates";

process.env.WORKSHAPE_DB = ":memory:";
const root = new URL("../", import.meta.url).pathname;

test("all built-in tools and eight installation templates come from the validated YAML catalog", () => {
  const compiled = compileToolCatalog(root);
  assert.deepEqual(compiled, JSON.parse(readFileSync(new URL("../src/generated/tool-catalog.json", import.meta.url), "utf8")));
  assert.equal(toolManifests.length, 12);
  assert.equal(workspaceTemplates.length, 8);
  assert.deepEqual(db().prepare("SELECT id FROM tools ORDER BY id").all().map(({ id }) => id), toolManifests.map(({ id }) => id).sort());
  for (const { source, manifest } of toolManifestEntries) {
    assert.deepEqual(parseToolManifest(readFileSync(join(root, source), "utf8")), manifest);
    const tool = db().prepare("SELECT kind, name, description FROM tools WHERE id = ?").get(manifest.id)!;
    assert.equal(tool.kind, manifest.kind); assert.equal(tool.name, manifest.name); assert.equal(tool.description, manifest.description);
    for (const object of Object.values(manifest.objects)) {
      assert.equal(db().prepare("SELECT name FROM objects WHERE id = ?").get(object.id)!.name, object.name);
      assert.ok(db().prepare("SELECT 1 FROM tool_object_links WHERE tool_id = ? AND object_id = ?").get(manifest.id, object.id));
    }
    if (manifest.id !== "recruitment") for (const table of manifest.table_bindings.operational)
      assert.ok(db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table), `${manifest.id}: ${table}`);
  }
  assert.equal(installationManifest("finance-actuals"), null);
  assert.equal(installationManifest("finance-suite")!.toolIds.length, 5);
  assert.equal(libraryToolManifest("finance-actuals").table_bindings.dbt_usage, "catalog_reference");
});

test("each adapter rejects substituted roles, audiences, table bindings, skills and execution references", () => {
  for (const manifest of toolManifests.filter((item) => item.id !== "recruitment")) {
    const key = Object.keys(manifest.forms)[0];
    for (const invalid of [
      { ...manifest, access_policy: "all-users" },
      { ...manifest, role_assignment: "automatic_grants" },
      { ...manifest, roles: { ...manifest.roles, superuser: { name: "Superuser", description: "All records and administration" } } },
      { ...manifest, forms: { ...manifest.forms, [key]: { ...manifest.forms[key], audience: "public" } } },
      { ...manifest, forms: { ...manifest.forms, [key]: { ...manifest.forms[key], implementation: "arbitrary-command" } } },
      { ...manifest, table_bindings: { ...manifest.table_bindings, operational: ["arbitrary_records"] } },
      { ...manifest, table_bindings: { ...manifest.table_bindings, dbt_models: ["policy_fixture"] } },
      { ...manifest, workflow: { ...manifest.workflow, states: {} } },
      { ...manifest, skills: { ...manifest.skills, arbitrary: { name: "Run code" } } },
    ]) assert.throws(() => validateToolManifest(invalid), /Invalid tool manifest/, manifest.id);
  }
});

test("compiler checks shared-object consistency, real dbt references and every Finance child fingerprint", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "workshape-tool-compiler-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  cpSync(join(root, "tools"), join(temp, "tools"), { recursive: true });
  cpSync(join(root, "dbt/models"), join(temp, "dbt/models"), { recursive: true });
  const initial = compileToolCatalog(temp);
  const path = join(temp, "tools/finance-planner/tool.yaml");
  const source = readFileSync(path, "utf8");
  const planner = parseToolManifest(source);
  writeFileSync(path, stringify({ ...planner, version: planner.version + 1, name: "Reviewed budget planner" }));
  assert.notEqual(compileToolCatalog(temp).bundles[0].digest, initial.bundles[0].digest);
  writeFileSync(path, source);
  writeFileSync(path, stringify({ ...planner, objects: { "finance-budgets": { ...planner.objects["finance-budgets" as keyof typeof planner.objects], name: "Conflicting budget object" } } }));
  assert.throws(() => compileToolCatalog(temp), /conflicting definitions/);
  writeFileSync(path, source);
  const schemaPath = join(temp, "dbt/models/schema.yml");
  const schemaSource = readFileSync(schemaPath, "utf8");
  const schema = parseManifestYaml(schemaSource) as { models: { name: string }[] };
  schema.models = schema.models.filter(({ name }) => name !== "gl_accounts");
  writeFileSync(schemaPath, stringify(schema));
  assert.throws(() => compileToolCatalog(temp), /missing dbt model gl_accounts/);
  writeFileSync(schemaPath, schemaSource);
  unlinkSync(join(temp, "dbt/models/gl_journals.sql"));
  assert.throws(() => compileToolCatalog(temp), /missing dbt model gl_journals/);
});

test("all templates enforce authorized, stale-safe and idempotent installation without granting roles", () => {
  const account = (name: string, role: "function_owner" | "employee") => {
    const email = `${name}@tool-catalog.invalid`;
    createAccount({ name, email, role, password: "Synthetic tool catalog test password" }); return accountByEmail(email)!;
  };
  const owner = account("Owner", "function_owner"), admin = account("Admin", "employee"), member = account("Member", "employee");
  for (const template of workspaceTemplates) {
    const domain = createDomain(owner, `Catalog ${template.id}`);
    setDomainMember(owner, domain.id, admin.id, "admin"); setDomainMember(owner, domain.id, member.id, "user");
    const definition = installationManifest(template.id)!;
    const input = { templateId: template.id, domainId: domain.id, newDomainName: "", proposalId: null, manifestDigest: definition.digest };
    assert.throws(() => approveWorkspaceTemplate(member, input), /unavailable/);
    assert.throws(() => approveWorkspaceTemplate(admin, { ...input, manifestDigest: "0".repeat(64) }), /definition changed/);
    assert.equal(approveWorkspaceTemplate(admin, input).changed, true);
    assert.equal(approveWorkspaceTemplate(admin, input).changed, false);
    const events = db().prepare("SELECT manifest_version, manifest_digest FROM setup_events WHERE domain_id = ?").all(domain.id);
    assert.equal(events.length, 1); assert.equal(events[0].manifest_version, definition.version); assert.equal(events[0].manifest_digest, definition.digest);
    assert.equal(db().prepare("SELECT COUNT(*) AS n FROM tool_memberships WHERE domain_id = ?").get(domain.id)!.n, 0);
    assert.throws(() => setDepartmentTool(member, { domainId: domain.id, templateId: template.id, installed: false }), /unavailable/);
    assert.equal(setDepartmentTool(admin, { domainId: domain.id, templateId: template.id, installed: false }), true);
    assert.equal(db().prepare("SELECT COUNT(*) AS n FROM module_objects WHERE domain_id = ?").get(domain.id)!.n, template.objectIds.length);
    assert.equal(setDepartmentTool(admin, { domainId: domain.id, templateId: template.id, installed: true, manifestDigest: definition.digest }), true);
  }
});
