import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount, type Actor } from "../src/lib/accounts";
import { saveDepartmentMap } from "../src/lib/department-process-maps";
import { processLandscape, removeProcessLandscapeLink, saveProcessLandscapeLink } from "../src/lib/process-landscape";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee"): Actor {
  const email = `${name}@landscape-fixture.invalid`;
  createAccount({ email, name, role, password: "Test account password only" });
  return accountByEmail(email)!;
}

test("process landscape shows only readable maps and only a source admin can manage a cross-department handoff", () => {
  const owner = account("landscape-owner", "function_owner");
  const admin = account("landscape-admin", "employee");
  const member = account("landscape-member", "employee");
  const sourceOnly = account("landscape-source-only", "employee");
  const outsider = account("landscape-outsider", "employee");
  const people = createDomain(owner, "People landscape");
  const technology = createDomain(owner, "Technology landscape");
  setDomainMember(owner, people.id, admin.id, "admin");
  setDomainMember(owner, technology.id, admin.id, "user");
  setDomainMember(owner, people.id, member.id, "user");
  setDomainMember(owner, technology.id, member.id, "user");
  setDomainMember(owner, people.id, sourceOnly.id, "user");
  const definition = { purpose: "", steps: [], connections: [], questions: [] };
  const source = saveDepartmentMap(owner, people.id, null, 0, { ...definition, name: "Employee onboarding" });
  const target = saveDepartmentMap(owner, technology.id, null, 0, { ...definition, name: "Provision equipment" });

  assert.deepEqual(processLandscape(outsider), { departments: [], maps: [], links: [] });
  assert.deepEqual(processLandscape(sourceOnly).maps.map((map) => map.name), ["Employee onboarding"]);
  assert.throws(() => saveProcessLandscapeLink(outsider, {
    sourceMapId: source.id, targetMapId: target.id, label: "Equipment request",
  }), /unavailable/);
  assert.throws(() => saveProcessLandscapeLink(member, {
    sourceMapId: source.id, targetMapId: target.id, label: "Equipment request",
  }), /source department admin/);
  assert.throws(() => saveProcessLandscapeLink(admin, {
    sourceMapId: source.id, targetMapId: source.id, label: "Equipment request",
  }), /another department/);
  saveProcessLandscapeLink(admin, { sourceMapId: source.id, targetMapId: target.id, label: "Equipment request" });
  const link = processLandscape(member).links[0];
  assert.equal(link?.label, "Equipment request");
  assert.deepEqual(processLandscape(sourceOnly).links, []);
  assert.deepEqual(processLandscape(outsider).links, []);
  saveProcessLandscapeLink(admin, { sourceMapId: source.id, targetMapId: target.id, label: "New starter equipment" });
  assert.equal(processLandscape(member).links.length, 1);
  assert.equal(processLandscape(member).links[0]?.label, "New starter equipment");
  assert.throws(() => removeProcessLandscapeLink(member, link!.id), /source department admin/);
  assert.deepEqual(removeProcessLandscapeLink(admin, link!.id), { removed: true });
  assert.deepEqual(processLandscape(member).links, []);
});
