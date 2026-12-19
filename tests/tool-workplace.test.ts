import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Actor } from "../src/lib/accounts";
import { departmentLibraryLinks } from "../src/lib/department-library";
import { moduleDetail, setDepartmentTool } from "../src/lib/module-setup";
import { resourcePermissions } from "../src/lib/resource-permissions";
import { addDocumentVersion, documentWorkspace, reviewDocumentVersion, teamToolCatalog } from "../src/lib/team-tools";
import { teamToolHref } from "../src/lib/team-views";
import { workplaceToolIds, type WorkplaceToolId } from "../src/lib/tool-adapters";
import { saveWorkplaceChange, workplaceWorkspace } from "../src/lib/workplace-tools";
import { workspaceSkill } from "../src/lib/workspace-skills";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function fixture(tag: string) {
  function person(name: string, role: "employee" | "function_owner" = "employee") {
    const email = `${tag}-${name}@workplace.invalid`;
    createAccount({ name, email, role, password: "Fictional workplace password" });
    return accountByEmail(email)!;
  }
  const owner = person("Owner", "function_owner"), admin = person("Admin"), member = person("Member");
  const peer = person("Peer"), outsider = person("Outsider");
  const { id } = createDomain(owner, tag + " operations"), other = createDomain(owner, tag + " other");
  setDomainMember(owner, id, admin.id, "admin");
  setDomainMember(owner, id, member.id, "user");
  setDomainMember(owner, id, peer.id, "user");
  for (const templateId of workplaceToolIds) {
    for (const domainId of [id, other.id]) setDepartmentTool(owner, { templateId, domainId, installed: true });
  }
  function read<T extends WorkplaceToolId>(tool: T, actor: Actor = member, domainId = id) {
    const result = workplaceWorkspace(actor, domainId, tool);
    assert.equal(result.workplace, tool);
    return result as Extract<typeof result, { workplace: T }>;
  }
  const save = (actor: Actor, raw: unknown, domainId = id) => saveWorkplaceChange(actor, domainId, raw);
  return { id, owner, admin, member, peer, other, outsider, read, save };
}

const resource = { operation: "add-resource", name: "Studio one", location: "Ground floor" };
const item = { operation: "add-item", code: "M-23", name: "Whiteboard markers", unit: "boxes", location: "Shelf 3", quantity: 8, reorderLevel: 2 };
const guide = { operation: "new-article", title: "Accessing the studio", topic: "Facilities", body: "Check in at reception." };

test("workplace tools require installation and current membership across catalog, object, direct and write paths", () => {
  const { id, member, admin, owner, outsider, read, save } = fixture("permissions");
  assert.deepEqual(moduleDetail(outsider, id).objects, []);
  assert.deepEqual(moduleDetail(outsider, id).tools, []);
  assert.deepEqual(teamToolCatalog(outsider), []);
  const inputs = { "resource-bookings": resource, "stock-control": item, "knowledge-base": guide };
  for (const tool of workplaceToolIds) {
    const links = departmentLibraryLinks(member, id);
    const object = teamToolCatalog(member).find((row) => row.id === tool)!.objectId;
    assert.equal(links.get("tool:" + tool), teamToolHref(id, tool));
    assert.equal(links.get("object:" + object), teamToolHref(id, tool));
    const checks = (subject: Actor) => resourcePermissions(owner, id, subject.id).resources.find((r) => r.id === tool)!.checks.map((c) => c.result);
    assert.deepEqual(checks(member), ["Allowed", "Denied"]);
    assert.deepEqual(checks(admin), ["Allowed", "Allowed"]);
    assert.deepEqual(checks(outsider), ["Denied", "Denied"]);
    assert.throws(() => read(tool, { ...outsider, role: "function_owner" }), /unavailable/);
    for (const actor of [outsider, member, { ...member, role: "function_owner" as const }])
      assert.throws(() => save(actor, inputs[tool]), /unavailable/);
    save(admin, inputs[tool]);
    const original = read(tool, admin);
    setDepartmentTool(admin, { domainId: id, templateId: tool, installed: false });
    assert.throws(() => read(tool, owner), /unavailable/);
    assert.throws(() => save(admin, inputs[tool]), /unavailable/);
    assert.ok(!departmentLibraryLinks(member, id).has("object:" + object));
    setDepartmentTool(admin, { domainId: id, templateId: tool, installed: true });
    assert.deepEqual(read(tool, admin), original);
  }
  setDomainMember(owner, id, admin.id, "user");
  setDomainMember(owner, id, member.id, null);
  for (const tool of workplaceToolIds) {
    assert.throws(() => read(tool, member), /unavailable/);
    assert.throws(() => save(admin, inputs[tool]), /unavailable/);
  }
});

test("a booking belongs to its organiser and resource, allows adjacent slots and blocks overlaps and stale changes", () => {
  const { id, admin, member, peer, owner, other, read, save } = fixture("calendar");
  const studio = save(admin, resource);
  assert.throws(() => save(admin, { ...resource, name: " STUDIO ONE " }), /already/);
  const slot = { ...studio, operation: "book", expectedRevision: 1, title: "Planning", day: "2099-02-03", start: "10:00", end: "12:00" };
  const schedule = (actor = member) => read("resource-bookings", actor);
  assert.throws(() => save(owner, slot, other.id), /unavailable/);
  assert.throws(() => save(member, { ...slot, day: "2020-02-03" }), /start time/);
  assert.throws(() => save(member, { ...slot, day: "2099-02-29" }), /fields/);
  assert.throws(() => save(member, { ...slot, start: "12:00" }), /end time/);
  assert.throws(() => save(member, { ...slot, organiserId: peer.id }), /fields/);
  const booking = save(member, slot);
  assert.equal(schedule().bookings[0].mine, true);
  assert.equal(schedule(peer).bookings[0].canCancel, false);
  assert.equal(schedule(admin).bookings[0].canCancel, true);
  assert.equal(read("resource-bookings", owner, other.id).bookings.length, 0);
  for (const [start, end] of [["09:00", "11:00"], ["11:00", "13:00"], ["10:05", "11:55"], ["09:00", "13:00"], ["10:00", "12:00"]])
    assert.throws(() => save(peer, { ...slot, start, end }), /overlaps/);
  const adjacent = save(peer, { ...slot, start: "12:00", end: "13:00" });
  const pause = { ...studio, operation: "pause", expectedRevision: 1 };
  assert.throws(() => save(admin, pause), /remaining bookings/);
  const cancel = { ...booking, operation: "cancel", note: "Rescheduled" };
  assert.throws(() => save(peer, cancel), /unavailable/);
  assert.throws(() => save(owner, cancel, other.id), /unavailable/);
  save(member, cancel);
  assert.throws(() => save(member, cancel), /cancelled/);
  save(admin, { ...cancel, ...adjacent });
  assert.equal(schedule().bookings[1].cancelledBy, admin.name);
  save(admin, pause);
  assert.throws(() => save(member, { ...slot, expectedRevision: 2 }), /changed/);
  save(admin, { ...pause, operation: "resume", expectedRevision: 2 });
  assert.throws(() => save(member, slot), /changed/);
  save(peer, { ...slot, expectedRevision: 3 });
  assert.equal(schedule().bookings.filter((b) => b.active).length, 1);
  setDomainMember(owner, id, member.id, null);
  assert.throws(() => save(member, { ...slot, day: "2099-02-04", expectedRevision: 3 }), /unavailable/);
});

test("Sydney clock changes reject skipped or ambiguous booking times", () => {
  const { admin, member, save } = fixture("clock");
  const room = save(admin, resource);
  const year = new Date().getUTCFullYear() + 1;
  for (const month of [3, 9]) {
    const firstSunday = new Date(Date.UTC(year, month, 1));
    firstSunday.setUTCDate(1 + (7 - firstSunday.getUTCDay()) % 7);
    const day = firstSunday.toISOString().slice(0, 10);
    const slot = { ...room, operation: "book", expectedRevision: 1, title: "Planning", day, start: "02:30", end: "04:00" };
    assert.throws(() => save(member, slot), /daylight saving/);
    save(member, { ...slot, start: "03:01" });
  }
});

test("stock changes are whole, nonnegative, department-scoped and have a matching balance history", () => {
  const { owner, member, admin, other, read, save } = fixture("stock");
  const record = save(admin, item);
  const readItem = () => read("stock-control").items[0];
  assert.throws(() => save(admin, { ...item, code: "m-23" }), /already/);
  save(owner, item, other.id);
  const use = { ...record, operation: "use", quantity: 6, expectedRevision: 1, note: "Team training" };
  for (const quantity of [-1, 0, 1.5, "5", 1e12]) assert.throws(() => save(member, { ...use, quantity }), /fields/);
  assert.throws(() => save(member, { ...use, quantity: 9 }), /Only 8/);
  assert.throws(() => save(owner, use, other.id), /unavailable/);
  for (const operation of ["count", "receive"]) assert.throws(() => save(member, { ...use, operation }), /unavailable/);
  save(member, use);
  assert.equal(readItem().quantity, 2);
  assert.throws(() => save(member, use), /changed/);
  save(admin, { ...use, operation: "receive", quantity: 8, expectedRevision: 2 });
  save(admin, { ...use, operation: "count", quantity: 0, expectedRevision: 3 });
  save(admin, { ...record, operation: "settings", location: "Bay 5", reorderLevel: 5, expectedRevision: 4 });
  assert.equal(readItem().location, "Bay 5");
  assert.equal(readItem().reorderLevel, 5);
  assert.deepEqual(readItem().movements.map((m) => [m.change, m.balance]), [[0, 0], [-10, 0], [8, 10], [-6, 2], [8, 8]]);
  assert.equal(readItem().movements[3].actor, member.name);
  assert.equal(read("stock-control", owner, other.id).items[0].quantity, 8);
});

test("drafts and former versions never reach readers and restoring an article needs a fresh publication", () => {
  const { id, owner, member, admin, other, read, save } = fixture("knowledge");
  const record = save(admin, guide);
  const articles = (actor = member) => read("knowledge-base", actor).articles;
  assert.deepEqual(articles(), []);
  const publish = { ...record, operation: "publish", expectedRevision: 1 };
  assert.throws(() => save(member, publish), /unavailable/);
  assert.throws(() => save(owner, publish, other.id), /unavailable/);
  assert.throws(() => save(admin, { ...publish, body: "Unsaved replacement" }), /fields/);
  save(admin, publish);
  assert.equal(articles()[0].live?.version, 1);
  assert.throws(() => save(admin, { ...publish, expectedRevision: 2 }), /Save a draft/);
  save(admin, { ...guide, ...record, operation: "edit-article", expectedRevision: 2, title: "New guide", body: "Private draft" });
  assert.doesNotMatch(JSON.stringify(articles()), /New guide|Private draft|history/);
  assert.equal(articles()[0].live?.body, guide.body);
  assert.throws(() => save(admin, { ...publish, expectedRevision: 2 }), /changed/);
  save(owner, { ...publish, expectedRevision: 3 });
  assert.doesNotMatch(JSON.stringify(articles()), /Check in at reception/);
  assert.equal(articles()[0].live?.version, 2);
  assert.equal(articles()[0].live?.publisher, owner.name);
  assert.match(JSON.stringify(articles(admin)), /Check in at reception/);
  assert.deepEqual(read("knowledge-base", owner, other.id).articles, []);
  save(admin, { ...record, operation: "archive", expectedRevision: 4 });
  assert.deepEqual(articles(), []);
  save(admin, { ...record, operation: "restore", expectedRevision: 5 });
  assert.deepEqual(articles(), []);
  save(admin, { ...publish, expectedRevision: 6 });
  assert.equal(articles()[0].live?.version, 3);
  setDomainMember(owner, id, admin.id, "user");
  assert.deepEqual(articles(admin), articles());
});

test("saving a worksheet requires both tools and an approved version and never publishes or duplicates on retry", () => {
  const { id, owner, member, admin, outsider, other, read, save } = fixture("worksheet");
  const install = (templateId: string, installed: boolean, domainId = id) =>
    setDepartmentTool(owner, { templateId, installed, domainId });
  install("document-review", true);
  install("document-review", true, other.id);
  const file = { title: "Studio access", filename: "studio.txt", mediaType: "text/plain",
    text: "Unselected material", bytes: Buffer.from("Unselected material") };
  const { id: documentId } = addDocumentVersion(member, id, { ...file, documentId: null, expectedVersion: null });
  const skill = workspaceSkill("procedure")!;
  const data = { operation: "save-worksheet", documentId, version: 1, requestId: randomUUID(), toolId: "document-review",
    title: guide.title, topic: guide.topic, skillId: skill.id, skillVersion: skill.version, sections: ["  ", " Check in. ", ""] };
  const current = () => documentWorkspace(admin, id, documentId).selected!;
  assert.equal(current().canDraftArticle, false);
  assert.throws(() => save(admin, data), /current approved/);
  reviewDocumentVersion(admin, id, { documentId, version: 1, decision: "approved", note: "" });
  assert.equal(current().canDraftArticle, true);
  assert.equal(documentWorkspace(member, id, documentId).selected!.canDraftArticle, false);
  for (const user of [member, outsider, { ...member, role: "function_owner" as const }])
    assert.throws(() => save(user, data), /unavailable/);
  assert.throws(() => save(owner, data, other.id), /current approved/);
  assert.throws(() => save(admin, { ...data, skillVersion: 99 }), /single-source/);
  assert.throws(() => save(admin, { ...data, skillId: "invoice-match", skillVersion: 1 }), /single-source/);
  assert.throws(() => save(admin, { ...data, toolId: "document-registry" }), /unavailable/);
  assert.throws(() => save(admin, { ...data, sections: ["", " ", ""] }), /Keep some/);
  assert.throws(() => save(admin, { ...data, sections: ["", "a".repeat(12000), ""] }), /12,000/);
  assert.throws(() => save(admin, { ...data, body: "unexpected" }), /fields/);
  const result = save(admin, data);
  assert.deepEqual(save(admin, data), result);
  assert.throws(() => save(admin, { ...data, title: "Another title" }), /already saved/);
  const articles = () => read("knowledge-base", admin).articles;
  assert.equal(articles().length, 1);
  const [draft] = articles();
  assert.ok("draft" in draft && draft.source?.current);
  assert.equal(draft.draft?.body, "Steps\nCheck in.");
  assert.equal(draft.live, null);
  assert.deepEqual(read("knowledge-base").articles, []);
  save(admin, { ...result, operation: "publish", expectedRevision: 1 });
  assert.doesNotMatch(JSON.stringify(read("knowledge-base").articles), /studio.txt|Unselected|source|procedure/i);
  addDocumentVersion(member, id, { ...file, documentId, expectedVersion: 1 });
  assert.throws(() => save(admin, { ...data, requestId: randomUUID() }), /current approved/);
  const [outdated] = articles();
  assert.ok("source" in outdated && outdated.source?.current === false);
  assert.equal(outdated.source.version, 1);
  install("knowledge-base", false);
  assert.throws(() => save(admin, data), /unavailable/);
  install("knowledge-base", true);
  install("document-review", false);
  assert.throws(() => save(admin, data), /unavailable/);
  assert.doesNotMatch(JSON.stringify(articles()), /studio.txt/);
  assert.equal(read("knowledge-base").articles[0].live?.body, "Steps\nCheck in.");
});
