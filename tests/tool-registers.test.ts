import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { departmentLibraryLinks } from "../src/lib/department-library";
import { moduleDetail, setDepartmentTool } from "../src/lib/module-setup";
import { resourcePermissions } from "../src/lib/resource-permissions";
import { updateRegisterEntry, createRegisterEntry, registerWorkspace, teamToolCatalog } from "../src/lib/team-tools";
import { registerToolIds } from "../src/lib/tool-adapters";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

test("decisions and risks keep separate department histories and reject stale or unauthorized changes", () => {
  const user = (name: string, role: "function_owner" | "employee" = "employee") => {
    const email = `${name}@registers.invalid`;
    createAccount({ name, email, role, password: "Fictional register test password" });
    return accountByEmail(email)!;
  };
  const owner = user("Owner", "function_owner"), admin = user("Admin"), member = user("Member"), outsider = user("Other");
  const { id } = createDomain(owner, "Fictional operations"), other = createDomain(owner, "Fictional support");
  setDomainMember(owner, id, admin.id, "admin");
  setDomainMember(owner, id, member.id, "user");
  for (const templateId of registerToolIds) {
    for (const domainId of [id, other.id]) setDepartmentTool(owner, { templateId, domainId, installed: true });
  }
  assert.deepEqual(moduleDetail(outsider, id).objects, []);
  assert.deepEqual(moduleDetail(outsider, id).tools, []);
  assert.deepEqual(teamToolCatalog(outsider), []);
  const links = departmentLibraryLinks(member, id);
  assert.equal(links.get("tool:risk-register"), `/team/${id}?view=risks`);
  assert.equal(links.get("object:team-decisions"), `/team/${id}?view=decisions`);
  for (const tool of registerToolIds) {
    const otherTool = tool === "decision-log" ? "risk-register" : "decision-log";
    const input = { title: `Sample ${tool}`, details: "Equipment supplier", person: "Operations", date: "2027-05-01" };
    const read = () => registerWorkspace(member, id, tool).entries;
    assert.throws(() => registerWorkspace(outsider, id, tool), /unavailable/);
    assert.throws(() => createRegisterEntry(outsider, id, tool, input), /unavailable/);
    assert.throws(() => createRegisterEntry(member, id, tool, { ...input, status: "closed" }), /title/);
    assert.throws(() => createRegisterEntry(member, id, tool, { ...input, date: "2027-02-30" }), /title/);
    assert.deepEqual(read(), []);
    const entry = createRegisterEntry(member, id, tool, input);
    assert.equal(read()[0].createdBy, member.name);
    assert.equal(read()[0].status, "active");
    assert.deepEqual(registerWorkspace(owner, other.id, tool).entries, []);
    const close = { id: entry.id, expectedRevision: 1, status: "closed", reason: "The supplier changed." };
    const review = { ...close, status: "active", nextReviewDate: "2099-01-01" };
    assert.throws(() => updateRegisterEntry(member, id, tool, review), /unavailable/);
    if (tool === "decision-log") assert.throws(() => updateRegisterEntry(admin, id, tool, review), /open risk/);
    assert.throws(() => updateRegisterEntry(member, id, tool, close), /unavailable/);
    assert.throws(() => updateRegisterEntry(owner, other.id, tool, close), /unavailable/);
    assert.throws(() => updateRegisterEntry(admin, id, otherTool, close), /unavailable/);
    assert.throws(() => updateRegisterEntry(admin, id, tool, { ...close, reason: "" }), /reason/);
    assert.throws(() => updateRegisterEntry(admin, id, tool, { ...close, status: "active" }), /changed/);
    updateRegisterEntry(admin, id, tool, close);
    assert.equal(read()[0].status, "closed");
    if (tool === "risk-register") assert.throws(() => updateRegisterEntry(admin, id, tool,
      { ...review, expectedRevision: 2 }), /changed/);
    assert.throws(() => updateRegisterEntry(admin, id, tool, { ...close, status: "active" }), /changed/);
    updateRegisterEntry(owner, id, tool, { ...close, status: "active", expectedRevision: 2, reason: "Original terms resumed." });
    assert.deepEqual(read()[0].events.map(({ actorName, reason }) => [actorName, reason]),
      [[admin.name, close.reason], [owner.name, "Original terms resumed."]]);
    const permissions = resourcePermissions(owner, id, member.id).resources.find((resource) => resource.id === tool);
    assert.deepEqual(permissions?.checks.map(({ result }) => result), ["Allowed", "Denied"]);
    setDepartmentTool(admin, { domainId: id, templateId: tool, installed: false });
    assert.throws(read, /unavailable/);
    assert.throws(() => createRegisterEntry(member, id, tool, input), /unavailable/);
    assert.throws(() => updateRegisterEntry(admin, id, tool, { ...close, expectedRevision: 3 }), /unavailable/);
    assert.ok(!teamToolCatalog(member).some(({ id }) => id === tool));
    setDepartmentTool(admin, { domainId: id, templateId: tool, installed: true });
    assert.equal(read()[0].revision, 3);
    if (tool === "risk-register") {
      assert.throws(() => updateRegisterEntry(admin, id, tool,
        { ...review, expectedRevision: 3, nextReviewDate: "2001-01-01" }), /future/);
      updateRegisterEntry(admin, id, tool, { ...review, expectedRevision: 3 });
      assert.equal(read()[0].date, review.nextReviewDate);
      assert.equal(read()[0].originalDate, input.date);
      assert.equal(read()[0].status, "active");
      assert.throws(() => updateRegisterEntry(admin, id, tool, { ...close, expectedRevision: 3 }), /changed/);
    }
  }
  setDomainMember(owner, id, member.id, null);
  assert.deepEqual(teamToolCatalog(member), []);
  assert.throws(() => registerWorkspace(member, id, "decision-log"), /unavailable/);
});
