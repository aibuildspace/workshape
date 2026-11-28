import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { assignProcessDomain, createDomain, listDomains, processDomainAssignments, saveDefinition } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

test("domains persist and only authorized users manage groupings", () => {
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
  assert.throws(() => assignProcessDomain(owner, id, "missing"), /existing domain/);
  assert.equal(assignProcessDomain(owner, id, domain.id), true);
  assert.equal(processDomainAssignments([id]).get(id), domain.id);
  assert.equal(assignProcessDomain(admin, id, null), true);
  assert.equal(processDomainAssignments([id]).get(id), null);
});
