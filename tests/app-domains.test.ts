import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { moduleDetail } from "../src/lib/module-setup";
import { assignProcessDomain, createDomain, DepartmentSettingsConflictError, domainSettings, listDomains, processDomainAssignments, saveDefinition, searchDomainMemberCandidates, setDomainMember, updateDomainSettings } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

test("departments persist and only authorized users manage groupings", () => {
  function account(name: string, role: "function_owner" | "hr" | "employee") {
    const email = name + "@domains.invalid";
    createAccount({ email, name, role, password: "Synthetic test account password" });
    return accountByEmail(email)!;
  }
  const admin = account("admin", "function_owner");
  const owner = account("owner", "hr");
  const employee = account("employee", "employee");
  const id = saveDefinition(admin, { id: null, revision: 0, ownerId: owner.id, hrReviewerId: "", questions: [],
    draft: { name: "Onboarding", purpose: "Welcome new staff.", escalation: null,
      fields: [{ key: "details", label: "Details", type: "text", required: true, options: [] }] },
  }, true).id;

  assert.throws(() => createDomain(employee, "People"), /Only the HR function owner/);
  const domain = createDomain(admin, "People");
  assert.deepEqual(listDomains(), [domain]);
  assert.throws(() => createDomain(admin, "people"), /already exists/);
  assert.throws(() => assignProcessDomain(employee, id, domain.id), /Only the app owner/);
  assert.throws(() => assignProcessDomain(owner, id, "missing"), /existing department/);
  assert.equal(assignProcessDomain(owner, id, domain.id), true);
  assert.equal(processDomainAssignments([id]).get(id), domain.id);
  assert.equal(assignProcessDomain(admin, id, null), true);
  assert.equal(processDomainAssignments([id]).get(id), null);

  assert.throws(() => domainSettings(employee, domain.id), /unavailable/);
  assert.throws(() => setDomainMember(employee, domain.id, employee.id, "admin"), /unavailable/);
  assert.throws(() => setDomainMember(admin, domain.id, "missing", "user"), /existing account/);
  assert.equal(setDomainMember(admin, domain.id, employee.id, "user"), true);
  assert.equal(domainSettings(employee, domain.id).canManage, false);
  assert.throws(() => setDomainMember(employee, domain.id, owner.id, "admin"), /unavailable/);
  assert.throws(() => assignProcessDomain(employee, id, domain.id), /Only the app owner/);
  const input = { id: null, revision: 0, ownerId: owner.id, hrReviewerId: "", questions: [],
    draft: { name: "Department draft", purpose: "Review a department request.", escalation: null,
      fields: [{ key: "details", label: "Details", type: "text" as const, required: true, options: [] }] } };
  assert.throws(() => saveDefinition(admin, input, false, "missing"), /existing department/);
  assert.throws(() => saveDefinition(owner, input, false, domain.id), /permission/);
  const draft = saveDefinition(admin, input, false, domain.id);
  assert.equal(moduleDetail(owner, domain.id).apps.find((app) => app.id === draft.id)?.canEdit, true);
  assert.equal(moduleDetail(employee, domain.id).apps.some((app) => app.id === draft.id), false);
  assert.throws(() => saveDefinition(admin, { ...input, ...draft }, false, domain.id), /existing department/);
  assert.equal(setDomainMember(admin, domain.id, employee.id, "user", true), true);
  assert.equal(assignProcessDomain(owner, id, domain.id), true);
  assert.equal(assignProcessDomain(employee, id, null), true);
  assert.equal(setDomainMember(admin, domain.id, employee.id, "admin"), true);
  assert.equal(domainSettings(employee, domain.id).canManage, true);
  assert.equal(setDomainMember(employee, domain.id, owner.id, "user"), true);

  const other = createDomain(admin, "Finance");
  const details = { domainId: domain.id, revision: 1, name: " People Operations ", description: " Hiring and onboarding " };
  assert.throws(() => updateDomainSettings(owner, details), /unavailable/);
  assert.throws(() => updateDomainSettings(employee, { ...details, domainId: other.id }), /unavailable/);
  assert.throws(() => updateDomainSettings(employee, { ...details, name: "finance" }), /already in use/);
  assert.throws(() => updateDomainSettings(employee, { ...details, name: " " }), /department name/);
  assert.deepEqual(updateDomainSettings(employee, details), { name: "People Operations", description: "Hiring and onboarding", revision: 2 });
  assert.throws(() => updateDomainSettings(admin, details), (error) => {
    assert.ok(error instanceof DepartmentSettingsConflictError);
    assert.deepEqual(error.latest, { name: "People Operations", description: "Hiring and onboarding", revision: 2 });
    return true;
  });
  assert.equal(moduleDetail(owner, domain.id).description, "Hiring and onboarding");
  assert.equal(processDomainAssignments([draft.id]).get(draft.id), domain.id);
  assert.equal(domainSettings(owner, domain.id).name, "People Operations");
  assert.equal(setDomainMember(admin, domain.id, employee.id, null), true);
  assert.throws(() => domainSettings(employee, domain.id), /unavailable/);
});

test("member picker searches a bounded directory without exposing members to non-admins", () => {
  createAccount({ email: "directory-owner@domains.invalid", name: "Directory owner", role: "function_owner",
    password: "Synthetic test account password" });
  createAccount({ email: "directory-outsider@domains.invalid", name: "Directory outsider", role: "employee",
    password: "Synthetic test account password" });
  const owner = accountByEmail("directory-owner@domains.invalid")!;
  const outsider = accountByEmail("directory-outsider@domains.invalid")!;
  const department = createDomain(owner, "Directory search");
  const hash = (db().prepare("SELECT password_hash AS hash FROM users WHERE id = ?").get(owner.id) as { hash: string }).hash;
  for (let index = 1; index <= 45; index++) db().prepare(`INSERT INTO users
    (id, email, name, role, password_hash) VALUES (?, ?, ?, 'employee', ?)`).run(
    randomUUID(), `taylor-${index}@domains.invalid`, `Taylor ${String(index).padStart(2, "0")}`, hash);
  const first = searchDomainMemberCandidates(owner, { domainId: department.id, query: "Taylor", cursor: null });
  assert.equal(first.accounts.length, 20);
  assert.ok(first.nextCursor);
  const second = searchDomainMemberCandidates(owner, { domainId: department.id, query: "Taylor", cursor: first.nextCursor });
  assert.equal(second.accounts.length, 20);
  assert.ok(second.nextCursor);
  const third = searchDomainMemberCandidates(owner, { domainId: department.id, query: "Taylor", cursor: second.nextCursor });
  assert.equal(third.accounts.length, 5);
  assert.equal(third.nextCursor, null);
  assert.equal(new Set([...first.accounts, ...second.accounts, ...third.accounts].map((account) => account.id)).size, 45);
  setDomainMember(owner, department.id, first.accounts[0].id, "user");
  assert.equal(searchDomainMemberCandidates(owner, { domainId: department.id, query: first.accounts[0].email,
    cursor: null }).accounts.length, 0);
  assert.equal(searchDomainMemberCandidates(owner, { domainId: department.id, query: "%%", cursor: null }).accounts.length, 0);
  assert.throws(() => searchDomainMemberCandidates(outsider, { domainId: department.id, query: "Taylor", cursor: null }), /unavailable/);
  assert.throws(() => searchDomainMemberCandidates(owner, { domainId: department.id, query: "T", cursor: null }), /two characters/);
});
