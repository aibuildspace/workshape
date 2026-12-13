import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { approveWorkspaceTemplate, moduleDetail } from "../src/lib/module-setup";
import { actionWorkspace, addDocumentComment, addDocumentVersion, canSuggestRegistryDetails, changeTeamAction,
  confirmDocumentCurrent, createTeamAction,
  documentFile, documentRegistryRows, documentWorkspace, listTeamWork, reviewDocumentVersion,
  setDocumentArchived, teamToolCatalog, updateDocumentMetadata } from "../src/lib/team-tools";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { readDocumentList } from "../src/lib/team-views";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee" = "employee") {
  const email = `${name}@team-tools.invalid`;
  createAccount({ email, name, role, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("action and document templates install as scoped tools with reviewed state changes", () => {
  const owner = account("team-owner", "function_owner");
  const admin = account("team-admin");
  const member = account("team-member");
  const other = account("team-other");
  const outsider = account("team-outsider");
  const domain = createDomain(owner, "Operations");
  setDomainMember(owner, domain.id, admin.id, "admin");
  setDomainMember(owner, domain.id, member.id, "user");
  setDomainMember(owner, domain.id, other.id, "user");
  for (const templateId of ["action-tracker", "document-review"])
    assert.equal(approveWorkspaceTemplate(admin, { templateId, domainId: domain.id,
      newDomainName: "", proposalId: null }).changed, true);
  assert.deepEqual(moduleDetail(member, domain.id).tools.map((item) => item.id), ["action-tracker", "document-review"]);
  assert.deepEqual(moduleDetail(outsider, domain.id).tools, []);
  assert.equal(teamToolCatalog(member).length, 2);
  assert.equal(teamToolCatalog(outsider).length, 0);
  assert.ok(actionWorkspace(owner, domain.id).people.some((person) => person.id === owner.id));

  assert.throws(() => createTeamAction(outsider, domain.id, { title: "Prepare pack", details: "",
    assigneeId: member.id, dueDate: null }), /unavailable/);
  assert.throws(() => createTeamAction(member, domain.id, { title: "Prepare pack", details: "",
    assigneeId: outsider.id, dueDate: null }), /Choose a member/);
  const action = createTeamAction(member, domain.id, { title: "Prepare pack", details: "For review",
    assigneeId: other.id, dueDate: "2026-12-05" });
  assert.deepEqual(listTeamWork(other).actions.map((item) => item.id), [action.id]);
  assert.equal(listTeamWork(outsider).actions.length, 0);
  assert.throws(() => changeTeamAction(member, domain.id, { id: action.id, expectedRevision: 1,
    operation: "complete", note: "Done with evidence", assigneeId: null }), /unavailable/);
  assert.throws(() => changeTeamAction(other, domain.id, { id: action.id, expectedRevision: 1,
    operation: "assign", note: "", assigneeId: member.id }), /unavailable/);
  assert.equal(changeTeamAction(other, domain.id, { id: action.id, expectedRevision: 1,
    operation: "complete", note: "Pack sent for review", assigneeId: null }).revision, 2);
  assert.throws(() => changeTeamAction(other, domain.id, { id: action.id, expectedRevision: 1,
    operation: "complete", note: "Again", assigneeId: null }), /changed/);
  assert.equal(actionWorkspace(member, domain.id).actions[0].events.length, 2);
  assert.throws(() => actionWorkspace(outsider, domain.id), /unavailable/);
  changeTeamAction(admin, domain.id, { id: action.id, expectedRevision: 2,
    operation: "reopen", note: "Needs one correction", assigneeId: null });
  changeTeamAction(admin, domain.id, { id: action.id, expectedRevision: 3,
    operation: "assign", note: "Member will correct it", assigneeId: member.id });
  assert.equal(actionWorkspace(member, domain.id).actions[0].assigneeId, member.id);
  assert.equal(actionWorkspace(member, domain.id).actions[0].isMine, true);
  assert.equal(actionWorkspace(admin, domain.id).actions[0].isMine, false);
  const another = createTeamAction(member, domain.id, { title: "Schedule training", details: "", assigneeId: member.id, dueDate: null });
  const focused = actionWorkspace(member, domain.id, action.id);
  assert.deepEqual(focused.actions.map(({ id }) => id), [action.id]);
  assert.equal(focused.actions[0].canComplete, true);
  assert.equal(focused.people.length, 0);
  assert.ok(actionWorkspace(admin, domain.id, another.id).people.length > 0);
  assert.throws(() => actionWorkspace(outsider, domain.id, action.id), /unavailable/);

  const first = addDocumentVersion(member, domain.id, { documentId: null, expectedVersion: null,
    title: "Project plan", filename: "plan-v1.txt", mediaType: "text/plain",
    text: "First plan", bytes: Buffer.from("First plan") });
  assert.deepEqual(listTeamWork(admin).documents.map((item) => item.id), [first.id]);
  const pending = readDocumentList("project v1", "pending", false);
  const matching = documentWorkspace(admin, domain.id, undefined, pending);
  assert.deepEqual(matching.documents.map(({ id }) => id), [first.id]);
  assert.equal(matching.selected, null);
  assert.throws(() => documentWorkspace(outsider, domain.id, undefined, pending), /unavailable/);
  assert.equal(listTeamWork(member).documents.length, 0);
  assert.throws(() => documentWorkspace(outsider, domain.id, first.id), /unavailable/);
  assert.throws(() => documentFile(outsider, domain.id, first.id, 1), /unavailable/);
  assert.equal(documentFile(admin, domain.id, first.id, 1).bytes.toString(), "First plan");
  assert.throws(() => addDocumentVersion(member, domain.id, { documentId: first.id, expectedVersion: 1,
    title: "Project plan", filename: "plan-v2.txt", mediaType: "text/plain",
    text: "Second plan", bytes: Buffer.from("Second plan") }), /Review the current version/);
  addDocumentComment(other, domain.id, { documentId: first.id, version: 1, text: "Please add dates." });
  assert.throws(() => reviewDocumentVersion(member, domain.id, { documentId: first.id,
    version: 1, decision: "approved", note: "" }), /unavailable/);
  reviewDocumentVersion(admin, domain.id, { documentId: first.id, version: 1,
    decision: "returned", note: "Add the missing dates." });
  assert.throws(() => reviewDocumentVersion(admin, domain.id, { documentId: first.id,
    version: 1, decision: "approved", note: "" }), /already reviewed/);
  assert.throws(() => addDocumentVersion(other, domain.id, { documentId: first.id, expectedVersion: 1,
    title: "Project plan", filename: "plan-v2.txt", mediaType: "text/plain",
    text: "Second plan", bytes: Buffer.from("Second plan") }), /unavailable/);
  const second = addDocumentVersion(member, domain.id, { documentId: first.id, expectedVersion: 1,
    title: "Project plan", filename: "plan-v2.txt", mediaType: "text/plain",
    text: "Second plan with dates", bytes: Buffer.from("Second plan with dates") });
  assert.equal(second.version, 2);
  const detail = documentWorkspace(member, domain.id, first.id).selected!;
  assert.deepEqual(detail.versions.map((item) => item.text), ["Second plan with dates", "First plan"]);
  assert.equal(detail.versions[1].comments[0].text, "Please add dates.");
  assert.throws(() => reviewDocumentVersion(admin, domain.id, { documentId: first.id,
    version: 1, decision: "approved", note: "" }), /no longer current/);
  reviewDocumentVersion(admin, domain.id, { documentId: first.id, version: 2,
    decision: "approved", note: "Ready to use." });
  assert.equal(listTeamWork(admin).documents.length, 0);
  assert.equal(documentWorkspace(member, domain.id, first.id).selected?.status, "approved");
  const afterReview = documentWorkspace(admin, domain.id, first.id, readDocumentList("project", "pending", false));
  assert.equal(afterReview.documents.length, 0);
  assert.equal(afterReview.selected?.status, "approved");
  assert.throws(() => documentWorkspace(member, domain.id, "00000000-0000-0000-0000-000000000000"), /unavailable/);
});

test("document registry works as a standalone department tool with controlled metadata and archive", () => {
  const owner = account("registry-owner", "function_owner");
  const admin = account("registry-admin");
  const member = account("registry-member");
  const recordOwner = account("registry-record-owner");
  const outsider = account("registry-outsider");
  const domain = createDomain(owner, "Registry department");
  setDomainMember(owner, domain.id, admin.id, "admin");
  setDomainMember(owner, domain.id, member.id, "user");
  setDomainMember(owner, domain.id, recordOwner.id, "user");
  approveWorkspaceTemplate(admin, { templateId: "document-registry", domainId: domain.id,
    newDomainName: "", proposalId: null });
  assert.deepEqual(moduleDetail(member, domain.id).tools.map((item) => item.id), ["document-registry"]);
  assert.throws(() => documentWorkspace(outsider, domain.id), /unavailable/);
  assert.throws(() => documentRegistryRows(outsider, domain.id), /unavailable/);
  assert.throws(() => canSuggestRegistryDetails(outsider, domain.id), /unavailable/);
  assert.doesNotThrow(() => canSuggestRegistryDetails(member, domain.id));

  const input = { documentId: null, expectedVersion: null, title: "Safety policy", filename: "policy.txt",
    mediaType: "text/plain", text: "Synthetic policy", bytes: Buffer.from("Synthetic policy"),
    referenceCode: "POL-001", category: "Policy", ownerId: recordOwner.id,
    reviewDueDate: "2000-01-15", description: "Annual review" };
  const saved = addDocumentVersion(member, domain.id, input);
  assert.equal(documentWorkspace(member, domain.id, saved.id).selected?.referenceCode, "POL-001");
  assert.equal(documentRegistryRows(member, domain.id)[0].ownerName, recordOwner.name);
  assert.equal(listTeamWork(admin).documents.find((item) => item.id === saved.id)?.view, "registry");
  assert.equal(listTeamWork(recordOwner).dueDocuments.length, 0);
  assert.throws(() => addDocumentVersion(admin, domain.id, { ...input, title: "Duplicate",
    referenceCode: "pol-001" }), /already used/);
  assert.throws(() => addDocumentVersion(member, domain.id, { ...input, title: "Wrong owner",
    referenceCode: "POL-002", ownerId: outsider.id }), /current department member/);
  assert.throws(() => setDocumentArchived(member, domain.id, { documentId: saved.id,
    expectedRevision: 1, archive: true }), /unavailable/);
  assert.throws(() => setDocumentArchived(admin, domain.id, { documentId: saved.id,
    expectedRevision: 1, archive: true }), /pending version/);
  const changed = updateDocumentMetadata(member, domain.id, { documentId: saved.id, expectedRevision: 1,
    title: "Safety policy", referenceCode: "POL-001", category: "Operations", ownerId: recordOwner.id,
    reviewDueDate: "2000-02-15", description: "Annual review" });
  assert.equal(changed.revision, 2);
  assert.throws(() => updateDocumentMetadata(member, domain.id, { documentId: saved.id,
    expectedRevision: 1, title: "Stale" }), /changed/);
  assert.throws(() => updateDocumentMetadata(outsider, domain.id, { documentId: saved.id,
    expectedRevision: 2, title: "Outsider" }), /unavailable/);
  assert.throws(() => updateDocumentMetadata(recordOwner, domain.id, { documentId: saved.id,
    expectedRevision: 2, title: "Owner only" }), /unavailable/);
  reviewDocumentVersion(admin, domain.id, { documentId: saved.id, version: 1,
    decision: "approved", note: "Ready" });
  assert.equal(listTeamWork(recordOwner).dueDocuments.find((item) => item.id === saved.id)?.overdue, true);
  assert.equal(listTeamWork(member).dueDocuments.length, 0);
  assert.throws(() => confirmDocumentCurrent(member, domain.id, { documentId: saved.id,
    expectedRevision: 2, expectedVersion: 1, nextReviewDueDate: "2099-01-01",
    note: "Still current" }), /unavailable/);
  assert.throws(() => confirmDocumentCurrent(recordOwner, domain.id, { documentId: saved.id,
    expectedRevision: 2, expectedVersion: 1, nextReviewDueDate: "2000-01-01",
    note: "Still current" }), /after today/);
  const replacement = addDocumentVersion(recordOwner, domain.id, { ...input, documentId: saved.id,
    expectedVersion: 1, filename: "policy-v2.txt", text: "Updated policy", bytes: Buffer.from("Updated policy") });
  assert.equal(replacement.version, 2);
  assert.equal(listTeamWork(recordOwner).dueDocuments.length, 0);
  assert.throws(() => confirmDocumentCurrent(recordOwner, domain.id, { documentId: saved.id,
    expectedRevision: 2, expectedVersion: 1, nextReviewDueDate: "2099-01-01",
    note: "Still current" }), /changed/);
  reviewDocumentVersion(admin, domain.id, { documentId: saved.id, version: 2,
    decision: "approved", note: "Ready" });
  assert.equal(confirmDocumentCurrent(recordOwner, domain.id, { documentId: saved.id,
    expectedRevision: 2, expectedVersion: 2, nextReviewDueDate: "2099-01-01",
    note: "Checked the updated policy" }).revision, 3);
  assert.equal(listTeamWork(recordOwner).dueDocuments.length, 0);
  assert.equal(documentWorkspace(recordOwner, domain.id, saved.id).selected?.checks[0].version, 2);
  assert.equal(setDocumentArchived(admin, domain.id, { documentId: saved.id,
    expectedRevision: 3, archive: true }).revision, 4);
  assert.equal(documentWorkspace(member, domain.id, saved.id).selected?.events.length, 2);
  const archived = documentWorkspace(member, domain.id, saved.id, readDocumentList("policy", undefined, true));
  assert.equal(archived.listOptions?.filter, "archived");
  assert.deepEqual(archived.documents.map(({ id }) => id), [saved.id]);
  assert.deepEqual(documentWorkspace(member, domain.id, undefined, readDocumentList("", "approved", true)).documents, []);
  assert.equal(documentRegistryRows(member, domain.id)[0].archivedAt !== null, true);
  const archivedFilter = readDocumentList("policy-v2.txt annual", "archived", true);
  assert.deepEqual(documentRegistryRows(member, domain.id, archivedFilter).map(({ id }) => id), [saved.id]);
  assert.deepEqual(documentRegistryRows(member, domain.id, readDocumentList("annual", "active", true)), []);
  assert.deepEqual(documentRegistryRows(member, domain.id, readDocumentList("different reference", "archived", true)), []);
  assert.throws(() => documentRegistryRows(outsider, domain.id, archivedFilter), /unavailable/);
  assert.equal(documentFile(member, domain.id, saved.id, 1).bytes.toString(), "Synthetic policy");
  assert.throws(() => addDocumentComment(member, domain.id, { documentId: saved.id,
    version: 1, text: "Change" }), /unavailable/);
  assert.throws(() => addDocumentVersion(member, domain.id, { ...input, documentId: saved.id,
    expectedVersion: 2 }), /Restore/);
  assert.equal(setDocumentArchived(admin, domain.id, { documentId: saved.id,
    expectedRevision: 4, archive: false }).revision, 5);
  assert.equal(documentWorkspace(member, domain.id, saved.id).selected?.archivedAt, null);
});
