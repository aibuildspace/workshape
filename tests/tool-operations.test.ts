import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Actor } from "../src/lib/accounts";
import { departmentLibraryLinks } from "../src/lib/department-library";
import { moduleDetail, setDepartmentTool } from "../src/lib/module-setup";
import { operationsWorkspace, saveResourceChange } from "../src/lib/operations-tools";
import { financeDetail } from "../src/lib/finance";
import { changeHandoff, incidentHandoff, stockHandoffs } from "../src/lib/tool-handoffs";
import { saveWorkplaceChange, workplaceWorkspace } from "../src/lib/workplace-tools";
import { resourcePermissions } from "../src/lib/resource-permissions";
import { actionWorkspace, teamToolCatalog, workDate } from "../src/lib/team-tools";
import { deskDestination, teamToolHref } from "../src/lib/team-views";
import { operationsToolIds, type OperationsToolId } from "../src/lib/tool-adapters";
import { workReturn } from "../src/lib/work-queue";
import { caseDetail, createDomain, decideCase, editableProcess, saveDefinition, setAppTemplateInstalled,
  setDomainMember, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function setup(prefix: string) {
  function person(name: string, role: "employee" | "function_owner" = "employee") {
    const email = `${prefix}-${name}@operations.invalid`;
    createAccount({ name, email, role, password: "Fictional operations test password" });
    return accountByEmail(email)!;
  }
  const owner = person("Owner", "function_owner"), admin = person("Admin"), member = person("Member"), outsider = person("Outsider");
  const { id } = createDomain(owner, prefix + " department"), other = createDomain(owner, prefix + " other");
  setDomainMember(owner, id, admin.id, "admin");
  setDomainMember(owner, id, member.id, "user");
  setDomainMember(owner, other.id, member.id, "user");
  for (const templateId of operationsToolIds) {
    for (const domainId of [id, other.id]) setDepartmentTool(owner, { domainId, templateId, installed: true });
  }
  function read<T extends OperationsToolId>(tool: T, actor: Actor = member, domainId = id) {
    const result = operationsWorkspace(actor, domainId, tool);
    assert.equal(result.toolId, tool);
    return result as Extract<typeof result, { toolId: T }>;
  }
  return { owner, admin, member, outsider, id, other, read };
}

test("tool and object links follow membership and installation, and admins manage department records", () => {
  const { owner, admin, member, outsider, id, read } = setup("placement");
  assert.deepEqual(moduleDetail(outsider, id).tools, []);
  assert.deepEqual(moduleDetail(outsider, id).objects, []);
  assert.deepEqual(teamToolCatalog(outsider), []);
  const links = departmentLibraryLinks(member, id);
  for (const tool of operationsToolIds) {
    assert.equal(links.get("tool:" + tool), teamToolHref(id, tool));
    const object = teamToolCatalog(member).find((row) => row.id === tool && row.domainId === id)!.objectId;
    assert.equal(links.get("object:" + object), teamToolHref(id, tool));
    assert.throws(() => read(tool, outsider), /unavailable/);
    assert.throws(() => read(tool, { ...outsider, role: "function_owner" }), /unavailable/);
    const access = (actor: Actor) => resourcePermissions(owner, id, actor.id).resources.find((row) => row.id === tool)!.checks;
    assert.ok(access(outsider).every((check) => check.result === "Denied"));
    assert.equal(access(member).at(-1)?.result, tool === "service-desk" ? "Conditional" : "Denied");
    assert.equal(access(admin).at(-1)?.result, tool === "service-desk" ? "Conditional" : "Allowed");
    setDepartmentTool(admin, { domainId: id, templateId: tool, installed: false });
    assert.throws(() => read(tool, owner), /unavailable/);
    assert.ok(!departmentLibraryLinks(member, id).has("object:" + object));
  }
  assert.throws(() => read("action-tracker" as OperationsToolId), /unavailable/);
  assert.equal(workReturn({ from: "desk", return: "//example.invalid" }), undefined);
  assert.equal(workReturn(deskDestination(id).origin)?.href, teamToolHref(id, "service-desk"));
  const origin = { from: "desk", return: `department=${id}&queue=other&urgency=High&type=Incident&q=private&url=//example.invalid` };
  const back = workReturn(origin)!;
  assert.equal(back.href, teamToolHref(id, "service-desk") + "&type=Incident&urgency=High");
  assert.doesNotMatch(back.origin.return!, /private|example|other/);
});

test("asset custody requires a current department member and prevents stale or impossible changes", () => {
  const { admin, owner, member, outsider, id, other, read } = setup("equipment");
  const asset = { operation: "register", name: "Projector", tag: "K-5", location: "Floor 2" };
  for (const actor of [member, outsider, { ...member, role: "function_owner" as const }])
    assert.throws(() => saveResourceChange(actor, id, asset), /unavailable/);
  const record = saveResourceChange(admin, id, asset);
  const current = () => read("asset-register").assets[0];
  assert.deepEqual(read("asset-register").people, []);
  assert.deepEqual(read("asset-register", owner, other.id).assets, []);
  assert.throws(() => saveResourceChange(admin, id, { ...asset, tag: " k-5 " }), /already/);
  saveResourceChange(owner, other.id, asset);
  const issue = { ...record, operation: "issue", holderId: member.id, expectedRevision: 1, dueDate: workDate() };
  assert.throws(() => saveResourceChange(admin, id, { ...issue, status: "available" }), /fields/);
  assert.throws(() => saveResourceChange(owner, other.id, issue), /unavailable/);
  assert.throws(() => saveResourceChange(admin, id, { ...issue, holderId: outsider.id }), /department member/);
  assert.throws(() => saveResourceChange(admin, id, { ...issue, dueDate: "2023-02-29" }), /fields/);
  assert.throws(() => saveResourceChange(admin, id, { ...issue, dueDate: "2000-01-01" }), /today/);
  saveResourceChange(admin, id, issue);
  assert.equal(current().holder, member.name);
  assert.equal(current().status, "issued");
  assert.throws(() => saveResourceChange(admin, id, issue), /changed/);
  const change = (operation: string, expectedRevision: number) => saveResourceChange(admin, id, {
    ...record, operation, expectedRevision, reason: "Condition checked",
  });
  assert.throws(() => change("retire", 2), /changed/);
  setDomainMember(owner, id, member.id, null);
  assert.throws(() => read("asset-register"), /unavailable/);
  change("return", 2);
  assert.throws(() => saveResourceChange(admin, id, { ...issue, expectedRevision: 3 }), /department member/);
  change("retire", 3);
  assert.throws(() => change("return", 4), /changed/);
  change("restore-asset", 4);
  saveResourceChange(admin, id, { ...record, expectedRevision: 5, operation: "edit-asset", name: "Projector", location: "Depot" });
  const restored = read("asset-register", admin).assets[0];
  assert.equal(restored.location, "Depot");
  assert.equal(restored.holder, null);
  assert.equal(restored.dueDate, null);
  assert.deepEqual(restored.events.map((event) => event.kind), ["Updated", "Restored", "Retired", "Returned", "Issued", "Registered"]);
  assert.match(restored.events[4].note, /Member/);
});

test("supplier reviews and contacts survive removal and reinstall with their own department history", () => {
  const { owner, admin, member, id, other, read } = setup("suppliers");
  const input = { operation: "add-supplier", name: "Fictional paper", category: "Stationery",
    contact: "contact@paper.invalid", reviewDate: "2000-01-01" };
  assert.throws(() => saveResourceChange(member, id, input), /unavailable/);
  const record = saveResourceChange(admin, id, input);
  const row = () => read("supplier-directory").suppliers[0];
  assert.throws(() => saveResourceChange(admin, id, { ...input, name: "FICTIONAL PAPER" }), /already/);
  const review = { ...record, operation: "review", reason: "Continue", expectedRevision: 1, reviewDate: "2099-01-01" };
  assert.throws(() => saveResourceChange(owner, other.id, review), /unavailable/);
  assert.throws(() => saveResourceChange(admin, id, { ...review, reviewDate: workDate() }), /future/);
  assert.throws(() => saveResourceChange(admin, id, { ...review, reason: " " }), /fields/);
  assert.throws(() => saveResourceChange(admin, id, { ...record, operation: "retire", reason: "Test", expectedRevision: 1 }), /unavailable/);
  saveResourceChange(admin, id, review);
  assert.throws(() => saveResourceChange(admin, id, review), /changed/);
  assert.equal(row().reviewDate, review.reviewDate);
  const edit = { ...record, operation: "edit-supplier", category: "Paper", contact: "Reception", expectedRevision: 2 };
  saveResourceChange(admin, id, edit);
  assert.equal(row().contact, "Reception");
  saveResourceChange(admin, id, { ...record, operation: "archive", expectedRevision: 3, reason: "Paused" });
  assert.throws(() => saveResourceChange(admin, id, { ...review, expectedRevision: 4 }), /changed/);
  setDepartmentTool(owner, { templateId: "supplier-directory", domainId: id, installed: false });
  const restore = { ...record, operation: "restore-supplier", reason: "Trading again", expectedRevision: 4 };
  assert.throws(() => saveResourceChange(admin, id, restore), /unavailable/);
  setDepartmentTool(owner, { templateId: "supplier-directory", domainId: id, installed: true });
  assert.equal(row().status, "archived");
  setDomainMember(owner, id, admin.id, "user");
  assert.throws(() => saveResourceChange(admin, id, restore), /unavailable/);
  saveResourceChange(owner, id, restore);
  assert.equal(row().status, "active");
  assert.deepEqual(row().events.map((event) => event.kind), ["Restored", "Archived", "Updated", "Reviewed", "Added"]);
  assert.equal(row().events[0].actor, owner.name);
});

test("service desk shows only participant summaries in its department, independent of intake and routing changes", () => {
  const { owner, admin, member, outsider, id, other, read } = setup("desk");
  const desk = (actor = member) => read("service-desk", actor);
  assert.equal(desk().intake, null);
  assert.ok(desk(owner).setup?.href?.includes(id));
  const install = { templateId: "service-requests", domainId: id, installed: true, expectedRevision: null, processId: null };
  const { id: form } = setAppTemplateInstalled(owner, install);
  assert.equal(desk().intake, null);
  const published = saveDefinition(owner, { ...editableProcess(owner, form), responderId: member.id }, true);
  assert.equal(desk().intake, null);
  assert.equal(desk(admin).intake, `/processes/${form}/request`);
  const answers = { request_type: "Service request", summary: "Extra gloves", urgency: "Normal", details: "Private context", impact: "A team" };
  const routine = submitRequest(admin, { processId: form, version: 1, requestKey: randomUUID(), answers });
  const incident = submitRequest(outsider, { processId: form, version: 1, requestKey: randomUUID(),
    answers: { ...answers, request_type: "Incident", urgency: "Critical", summary: "Depot closed" } });
  assert.deepEqual(desk().cases.map((row) => row.id), [incident.id, routine.id]);
  assert.ok(desk().cases.every((row) => row.needsAction));
  assert.doesNotMatch(JSON.stringify(desk()), /Private context/);
  assert.deepEqual(desk(admin).cases.map((row) => row.id), [routine.id]);
  assert.deepEqual(desk(owner).cases, []);
  assert.deepEqual(read("service-desk", member, other.id).cases, []);
  assert.throws(() => desk(outsider), /unavailable/);
  assert.equal(caseDetail(outsider, incident.id).isRequester, true);
  setAppTemplateInstalled(owner, { ...install, installed: false, processId: form, expectedRevision: published.revision });
  assert.equal(desk(admin).intake, null);
  assert.equal(desk().cases.length, 2);
  setDepartmentTool(admin, { templateId: "service-desk", domainId: id, installed: false });
  assert.throws(() => desk(), /unavailable/);
  assert.equal(caseDetail(member, incident.id).canReview, true);
});

test("only the current incident responder can share a reviewed action and the assignee gains no case access", () => {
  const { owner, admin, member, outsider, id, other } = setup("followup");
  const tracker = (installed: boolean) => setDepartmentTool(owner, { domainId: id, templateId: "action-tracker", installed });
  const form = setAppTemplateInstalled(owner, { templateId: "service-requests", domainId: id, installed: true,
    expectedRevision: null, processId: null });
  saveDefinition(owner, { ...editableProcess(owner, form.id), responderId: member.id }, true);
  const ticket = (type: string) => submitRequest(outsider, { processId: form.id, version: 1, requestKey: randomUUID(),
    answers: { request_type: type, summary: "Private summary", urgency: "High", details: "Private context", impact: "One person" } }).id;
  const incident = ticket("Incident"), routine = ticket("Service request");
  assert.equal(incidentHandoff(member, incident), null);
  tracker(true);
  assert.equal(incidentHandoff(member, routine), null);
  assert.equal(incidentHandoff(outsider, incident), null);
  assert.throws(() => incidentHandoff(owner, incident), /unavailable/);
  const { source } = incidentHandoff(member, incident)!;
  const fields = { title: "Inspect entry", details: "Check hinges", assigneeId: admin.id, dueDate: null };
  const review = { operation: "review", source, reviewId: null, fields };
  for (const actor of [owner, outsider, admin]) assert.throws(() => changeHandoff(actor, review), /unavailable/);
  assert.throws(() => changeHandoff(member, { ...review, source: { ...source, id: routine } }), /unavailable/);
  assert.throws(() => changeHandoff(member, { ...review, source: { ...source, domainId: other.id } }), /unavailable/);
  assert.throws(() => changeHandoff(member, { ...review, fields: { ...fields, assigneeId: outsider.id } }), /member/);
  const { reviewId } = changeHandoff(member, review).draft!;
  const confirm = { operation: "confirm", reviewId, source };
  assert.deepEqual(actionWorkspace(admin, id).actions, []);
  assert.equal(incidentHandoff(member, incident)?.saved.draft?.reviewId, reviewId);
  assert.throws(() => changeHandoff(member, { ...confirm, fields }), /fields/);
  assert.throws(() => changeHandoff(member, { ...review, reviewId: randomUUID() }), /draft changed/);
  const version = decideCase(member, incident, source.version, "start", "Private note").eventId;
  assert.throws(() => changeHandoff(member, confirm), /source changed/);
  const latest = { ...source, version };
  assert.throws(() => changeHandoff(member, { ...confirm, source: latest }), /source changed/);
  const edited = changeHandoff(member, { ...review, reviewId, source: latest, fields: { ...fields, title: "Inspect door" } });
  assert.throws(() => changeHandoff(member, { ...confirm, source: latest }), /draft changed/);
  const submit = { ...confirm, source: latest, reviewId: edited.draft!.reviewId };
  tracker(false);
  assert.throws(() => changeHandoff(member, submit), /unavailable/);
  tracker(true);
  setDomainMember(owner, id, admin.id, null);
  assert.throws(() => changeHandoff(member, submit), /member/);
  setDomainMember(owner, id, admin.id, "admin");
  const result = changeHandoff(member, submit);
  assert.deepEqual(changeHandoff(member, submit), result);
  const { actions } = actionWorkspace(admin, id);
  assert.equal(actions.length, 1);
  assert.ok(result.href?.includes(actions[0].id));
  assert.equal(actions[0].title, "Inspect door");
  assert.doesNotMatch(JSON.stringify(actions), /Private|caseId/i);
  assert.throws(() => caseDetail(admin, incident), /unavailable/);
  assert.equal(caseDetail(member, incident).status, "in_progress");
  decideCase(member, incident, version, "resolve", "Fixed");
  assert.equal(incidentHandoff(member, incident)?.saved.href, result.href);
  assert.equal(incidentHandoff(outsider, incident), null);
  assert.throws(() => changeHandoff(member, { ...review, source: latest }), /unavailable/);
});

test("low stock drafts stay private, recheck both departments and create one pending spend without receiving stock", () => {
  const { owner, member, admin, outsider, id, other } = setup("purchase");
  setDepartmentTool(owner, { domainId: id, templateId: "stock-control", installed: true });
  setDepartmentTool(owner, { domainId: other.id, templateId: "finance-suite", installed: true });
  const item = saveWorkplaceChange(admin, id, { operation: "add-item", code: "P01", name: "Paper", location: "Depot",
    unit: "reams", quantity: 4, reorderLevel: 3 });
  const source = { kind: "stock", id: item.id, domainId: id, version: 1 };
  const fields = { title: "Replenish paper", reason: "Private draft", period: "2027-02", amount: "25.75",
    account: "PAPER", costCenter: "OPS", financeId: other.id };
  const review = { operation: "review", source, fields, reviewId: null };
  assert.throws(() => changeHandoff(member, review), /source changed/);
  const use = (expectedRevision: number) => saveWorkplaceChange(member, id, { ...item, expectedRevision, operation: "use",
    quantity: 1, note: "For printing" });
  use(1);
  source.version++;
  assert.throws(() => changeHandoff({ ...admin, role: "function_owner" }, review), /unavailable/);
  assert.throws(() => stockHandoffs(outsider, id), /unavailable/);
  assert.throws(() => changeHandoff(member, { ...review, fields: { ...fields, financeId: id } }), /unavailable/);
  assert.throws(() => changeHandoff(member, { ...review, fields: { ...fields, amount: "0" } }), /greater than zero/);
  const saved = changeHandoff(member, review).draft!;
  const confirm = { operation: "confirm", source, reviewId: saved.reviewId };
  assert.deepEqual(stockHandoffs(member, id).saved[item.id].draft, saved);
  assert.deepEqual(stockHandoffs(owner, id).saved, {});
  assert.throws(() => changeHandoff(owner, confirm), /draft changed/);
  assert.deepEqual(financeDetail(owner, other.id, fields.period).spends, []);
  setDomainMember(owner, other.id, member.id, null);
  assert.throws(() => changeHandoff(member, confirm), /unavailable/);
  assert.doesNotMatch(JSON.stringify(stockHandoffs(member, id)), new RegExp(other.id));
  setDomainMember(owner, other.id, member.id, "user");
  use(2);
  source.version++;
  assert.throws(() => changeHandoff(member, confirm), /source changed/);
  changeHandoff(member, { ...confirm, operation: "discard" });
  assert.equal(stockHandoffs(member, id).saved[item.id], undefined);
  const latest = { ...confirm, reviewId: changeHandoff(member, review).draft!.reviewId };
  setDomainMember(owner, id, member.id, null);
  assert.throws(() => changeHandoff(member, latest), /unavailable/);
  setDomainMember(owner, id, member.id, "user");
  const result = changeHandoff(member, latest);
  assert.deepEqual(changeHandoff(member, latest), result);
  const { spends } = financeDetail(owner, other.id, fields.period);
  assert.equal(spends.length, 1);
  assert.equal(spends[0].status, "pending");
  assert.equal(spends[0].amount, 2575);
  assert.ok(result.href?.endsWith("#spend-" + spends[0].id));
  const stock = workplaceWorkspace(member, id, "stock-control");
  assert.ok(stock.workplace === "stock-control" && stock.items[0].quantity === 2);
  setDomainMember(owner, other.id, member.id, null);
  assert.deepEqual(stockHandoffs(member, id).saved, {});
  assert.throws(() => changeHandoff(member, latest), /unavailable/);
});
