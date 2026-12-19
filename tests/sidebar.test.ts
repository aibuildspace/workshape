import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { setDepartmentTool } from "../src/lib/module-setup";
import { changeSidebar, sidebarSettings } from "../src/lib/sidebar";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

test("sidebar shortcuts are personal, ordered, stale-safe and limited to the current tool catalog", () => {
  function person(name: string, role: "employee" | "function_owner" = "employee") {
    const email = `${name}@sidebar.invalid`;
    createAccount({ name, email, role, password: "Fictional sidebar password" });
    return accountByEmail(email)!;
  }
  const owner = person("Owner", "function_owner"), member = person("Member"), peer = person("Peer");
  const ops = createDomain(owner, "Operations"), tech = createDomain(owner, "Technology");
  const install = (domainId: string, installed: boolean) =>
    setDepartmentTool(owner, { templateId: "project-management", domainId, installed });
  for (const { id } of [ops, tech]) {
    install(id, true);
    setDomainMember(owner, id, member.id, "user");
  }
  const initial = sidebarSettings(member, true);
  const projects = initial.choices.filter(item => item.toolId === "project-management");
  assert.deepEqual(projects.map(p => p.department), ["Operations", "Technology"]);
  assert.equal(initial.choices.some(item => item.key === "organisation-chart:shared"), true);
  const [first, second] = projects;
  const pin = { operation: "pin", key: first.key, pinned: true };
  const forged = { ...peer, role: "function_owner" as const };
  assert.throws(() => changeSidebar(forged, pin), /unavailable/);
  assert.equal(sidebarSettings(forged, true).choices.some(item => item.key === first.key), false);
  assert.throws(() => changeSidebar(member, { ...pin, userId: peer.id }), /settings/);
  assert.throws(() => changeSidebar(member, { ...pin, key: "https://example.invalid" }), /unavailable/);
  changeSidebar(member, pin);
  changeSidebar(member, pin);
  assert.equal(sidebarSettings(member).revision, 1);
  const save = { operation: "save", keys: [second.key, "work", first.key], revision: 1 };
  assert.throws(() => changeSidebar(member, { ...save, keys: ["work", "work"] }), /once/);
  assert.throws(() => changeSidebar(member, { ...save, keys: ["home", "admin"] }), /available/);
  changeSidebar(member, save);
  assert.throws(() => changeSidebar(member, save), /changed/);
  const links = () => sidebarSettings(member).items.map(item => item.href);
  assert.deepEqual(links(), [`/team/${tech.id}?view=projects`, "/work", `/team/${ops.id}?view=projects`]);
  assert.deepEqual(sidebarSettings(peer).items, initial.items);
  setDomainMember(owner, ops.id, member.id, null);
  install(tech.id, false);
  assert.deepEqual(links(), ["/work"]);
  assert.throws(() => changeSidebar(member, { ...save, revision: 2 }), /available/);
  install(tech.id, true);
  assert.deepEqual(links(), [second.href, "/work"]);
  changeSidebar(member, { ...save, keys: [], revision: 2 });
  assert.deepEqual(links(), []);
  changeSidebar(member, { ...save, keys: initial.defaults, revision: 3 });
  assert.deepEqual(sidebarSettings(member).items, initial.items);
});
