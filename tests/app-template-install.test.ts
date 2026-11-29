import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { moduleDetail } from "../src/lib/module-setup";
import { appTemplateInstallations, caseDetail, createDomain, editableProcess, listEditableProcesses,
  listPublishedProcesses, publishedProcess, saveDefinition, setAppTemplateInstalled, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

test("app templates install as drafts and uninstall without losing cases or published versions", () => {
  function account(name: string, role: "function_owner" | "manager" | "employee", managerEmail?: string) {
    const email = `${name}@app-template.invalid`;
    createAccount({ email, name, role, managerEmail, password: "Synthetic test account password" });
    return accountByEmail(email)!;
  }
  const owner = account("template-owner", "function_owner");
  const manager = account("template-manager", "manager");
  const employee = account("template-employee", "employee", manager.email);
  const domain = createDomain(owner, "Template test department");
  const input = { templateId: "leave", domainId: domain.id, installed: true,
    processId: null, expectedRevision: null };
  assert.throws(() => setAppTemplateInstalled(employee, input), /Only the HR function owner/);
  assert.throws(() => setAppTemplateInstalled(owner, { ...input, domainId: randomUUID() }), /existing department/);
  const installed = setAppTemplateInstalled(owner, input);
  assert.equal(installed.version, null);
  assert.equal(moduleDetail(owner, domain.id).apps[0].version, null);
  assert.equal(appTemplateInstallations(employee).length, 0);
  assert.throws(() => setAppTemplateInstalled(owner, input), /already installed/);
  assert.throws(() => publishedProcess(installed.id), /unavailable/);

  const draft = editableProcess(owner, installed.id);
  assert.equal(draft.draft.name, "Leave request");
  const published = saveDefinition(owner, draft, true);
  assert.equal(published.version, 1);
  assert.equal(moduleDetail(owner, domain.id).apps[0].version, 1);
  assert.equal(listPublishedProcesses().some((item) => item.id === installed.id), true);
  const request = { processId: installed.id, version: 1, requestKey: randomUUID(),
    answers: { leave_type: "Annual leave", start_date: "2027-01-05", end_date: "2027-01-08", details: "" } };
  const previous = submitRequest(employee, request);
  assert.equal(previous.created, true);
  const removed = setAppTemplateInstalled(owner, { ...input, installed: false, processId: installed.id,
    expectedRevision: published.revision });
  assert.equal(removed.changed, true);
  assert.equal(moduleDetail(owner, domain.id).apps.length, 0);
  assert.equal(listEditableProcesses(owner).some((item) => item.id === installed.id), false);
  assert.equal(listPublishedProcesses().some((item) => item.id === installed.id), false);
  assert.throws(() => publishedProcess(installed.id), /unavailable/);
  assert.throws(() => submitRequest(employee, { ...request, requestKey: randomUUID() }), /version is unavailable/);
  assert.deepEqual(submitRequest(employee, request), { id: previous.id, created: false });
  assert.equal(caseDetail(employee, previous.id).id, previous.id);
  assert.throws(() => saveDefinition(owner, editableProcess(owner, installed.id), false), /Reinstall/);
  assert.throws(() => setAppTemplateInstalled(owner, { ...input, installed: false, processId: installed.id,
    expectedRevision: published.revision }), /changed/);

  const restored = setAppTemplateInstalled(owner, { ...input, processId: installed.id,
    expectedRevision: published.revision });
  assert.equal(restored.id, installed.id);
  assert.equal(restored.version, 1);
  assert.equal(publishedProcess(installed.id).version, 1);
  assert.equal(submitRequest(employee, { ...request, requestKey: randomUUID() }).created, true);
  assert.deepEqual(db().prepare("SELECT action FROM app_template_events WHERE process_id = ? ORDER BY id")
    .all(installed.id).map((row) => (row as { action: string }).action),
    ["installed", "uninstalled", "reinstalled"]);
});
