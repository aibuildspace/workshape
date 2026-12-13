import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { approveWorkspaceTemplate, departmentToolHistory, setDepartmentTool } from "../src/lib/module-setup";
import { defaultRecruitmentDesign } from "../src/lib/recruitment-fields";
import { recruitmentDesignPromptVersion } from "../src/lib/recruitment-ai";
import { recruitmentCsvHeaders, recruitmentCsvLimit } from "../src/lib/recruitment-csv";
import { recruitmentToolRoles } from "../src/lib/tool-role-definitions";
import { recruitmentToolManifest as manifest, recruitmentToolManifestDigest as digest } from "../src/lib/tool-manifests";
import { parseToolManifest } from "../src/lib/tool-manifest-yaml";
import { validateToolManifest } from "../src/lib/tool-manifest-schema";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { workspaceTemplate } from "../src/lib/workspace-templates";

process.env.WORKSHAPE_DB = ":memory:";
const source = readFileSync(new URL("../tools/recruitment/tool.yaml", import.meta.url), "utf8");

test("Recruitment YAML drives the compiled bundle, roles, import contract, design defaults and skill", () => {
  assert.deepEqual(parseToolManifest(source), manifest);
  assert.equal(createHash("sha256").update(JSON.stringify(manifest)).digest("hex"), digest);
  assert.equal(workspaceTemplate("recruitment")!.title, manifest.name);
  assert.deepEqual(workspaceTemplate("recruitment")!.objectIds, [manifest.objects.candidates.id]);
  assert.deepEqual(recruitmentToolRoles, manifest.roles);
  assert.equal(recruitmentDesignPromptVersion, manifest.skills.page_design.prompt_version);
  assert.deepEqual(recruitmentCsvHeaders, manifest.imports.csv.headers);
  assert.equal(recruitmentCsvLimit, manifest.imports.csv.max_bytes);
  const design = defaultRecruitmentDesign("Fictional studio");
  assert.deepEqual(design, { brandName: "Fictional studio", ...manifest.defaults.page_design });
  design.sections[0].title = "An edited department draft";
  assert.equal(defaultRecruitmentDesign("Another studio").sections[0].title, manifest.defaults.page_design.sections[0].title);
  const bindings = manifest.table_bindings;
  for (const table of [bindings.records, bindings.attachments, bindings.history, bindings.vacancies, bindings.vacancy_versions,
    bindings.vacancy_history, bindings.designs, bindings.design_history, bindings.memberships, bindings.membership_history])
    assert.ok(db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table), table);
});

test("tool manifests reject executable additions, unsupported references, access changes and invalid YAML", () => {
  const invalid = [
    { ...manifest, sql: "DROP TABLE users" },
    { ...manifest, id: "arbitrary-app" },
    { ...manifest, schema_version: 2 },
    { ...manifest, version: 0 },
    { ...manifest, access_policy: "all-users" },
    { ...manifest, roles: { ...manifest.roles, recruiter: { ...manifest.roles.recruiter, grants: ["publish"] } } },
    { ...manifest, table_bindings: { ...manifest.table_bindings, records: "users" } },
    { ...manifest, table_bindings: { ...manifest.table_bindings, dbt_models: ["nonexistent"] } },
    { ...manifest, forms: { ...manifest.forms, application: { ...manifest.forms.application, implementation: "https://unsafe.invalid" } } },
    { ...manifest, forms: { ...manifest.forms, manager_review: { ...manifest.forms.manager_review, audience: "public" } } },
    { ...manifest, views: { ...manifest.views, candidate: { ...manifest.views.candidate, audience: "public_published" } } },
    { ...manifest, workflow: { ...manifest.workflow, review_required_for: [] } },
    { ...manifest, skills: { ...manifest.skills, page_design: { ...manifest.skills.page_design, review_required: false } } },
    { ...manifest, defaults: { page_design: { ...manifest.defaults.page_design, sections: Array(3).fill(manifest.defaults.page_design.sections[0]) } } },
  ];
  for (const raw of invalid) assert.throws(() => validateToolManifest(raw), /Invalid tool manifest/);
  assert.throws(() => parseToolManifest(`${source}\nversion: 2`), /Invalid tool YAML/);
  assert.throws(() => parseToolManifest("a: &ref [example]\nb: *ref"), /aliases/);
  assert.throws(() => parseToolManifest("a: !unsupported value"), /Invalid tool YAML/);
  assert.throws(() => parseToolManifest("x".repeat(60_001)), /60 KB/);
});

test("human-approved installs record the manifest version without assigning roles or changing existing resources", () => {
  const account = (name: string, role: "function_owner" | "employee") => {
    const email = `${name}@tool-manifests.invalid`;
    createAccount({ name, email, role, password: "Fictional manifest test password" });
    return accountByEmail(email)!;
  };
  const owner = account("Owner", "function_owner"), member = account("Member", "employee");
  const domain = createDomain(owner, "Manifest department");
  setDomainMember(owner, domain.id, member.id, "user");
  const input = { templateId: "recruitment", domainId: domain.id, newDomainName: "", proposalId: null, manifestDigest: digest };
  const count = () => Number(db().prepare("SELECT COUNT(*) AS n FROM setup_events WHERE domain_id = ?").get(domain.id)!.n);
  assert.throws(() => approveWorkspaceTemplate(member, input), /unavailable/);
  assert.throws(() => approveWorkspaceTemplate(owner, { ...input, manifestDigest: "0".repeat(64) }), /definition changed/);
  assert.equal(count(), 0);
  assert.equal(approveWorkspaceTemplate(owner, input).changed, true);
  assert.equal(approveWorkspaceTemplate(owner, input).changed, false);
  assert.equal(count(), 1);
  const event = db().prepare("SELECT manifest_version, manifest_digest FROM setup_events WHERE domain_id = ?").get(domain.id)!;
  assert.equal(event.manifest_version, manifest.version);
  assert.equal(event.manifest_digest, digest);
  assert.equal(departmentToolHistory(owner, domain.id)[0].manifestVersion, manifest.version);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM tool_memberships WHERE domain_id = ?").get(domain.id)!.n, 0);
  assert.ok(db().prepare("SELECT 1 FROM tool_object_links WHERE tool_id = ? AND object_id = ?").get(manifest.id, manifest.objects.candidates.id));
  setDepartmentTool(owner, { domainId: domain.id, templateId: manifest.id, installed: false });
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM module_objects WHERE domain_id = ?").get(domain.id)!.n, 1);
  assert.equal(setDepartmentTool(owner, { domainId: domain.id, templateId: manifest.id, installed: true, manifestDigest: digest }), true);
  assert.equal(count(), 3);
});
