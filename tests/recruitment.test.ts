import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { moduleDetail, approveWorkspaceTemplate, setDepartmentTool } from "../src/lib/module-setup";
import { addRecruitmentCandidate, publicRecruitmentRole, publicRecruitmentRoles, publishRecruitmentRole,
  recruitmentCandidate, recruitmentDepartments, recruitmentDesign, recruitmentRole, recruitmentWorkspace,
  saveRecruitmentDesign, saveRecruitmentRole, submitRecruitmentApplication, updateRecruitmentCandidate } from "../src/lib/recruitment";
import { defaultRecruitmentDesign, validRecruitmentDesign } from "../src/lib/recruitment-fields";
import { sampleRecruitmentRole } from "../src/components/recruitment-presentation";
import { resourcePermissions } from "../src/lib/resource-permissions";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";
function person(name: string, role: Role) {
  const email = `${name}@recruitment.invalid`;
  createAccount({ name, email, role, password: "Synthetic recruitment password 2026" });
  return accountByEmail(email)!;
}
test("recruitment separates published candidate-facing pages from private HR records, with pinned applications", () => {
  const owner = person("RecruitmentOwner", "function_owner");
  const recruiter = person("Recruiter", "hr");
  const hrMember = person("HRMember", "hr");
  const admin = person("DepartmentAdmin", "manager");
  const outsider = person("Outsider", "employee");
  const department = createDomain(owner, "Recruitment fixture");
  const other = createDomain(owner, "Other recruitment");
  for (const user of [recruiter, admin]) setDomainMember(owner, department.id, user.id, "admin");
  setDomainMember(owner, department.id, hrMember.id, "user");
  assert.throws(() => recruitmentWorkspace(owner, department.id), /unavailable/);
  const install = () => approveWorkspaceTemplate(owner, { templateId: "recruitment", domainId: department.id, newDomainName: "", proposalId: null });
  assert.equal(install().changed, true);
  assert.equal(install().changed, false);
  assert.equal(recruitmentDepartments(recruiter)[0]?.id, department.id);
  for (const denied of [admin, hrMember, outsider]) {
    assert.deepEqual(recruitmentDepartments(denied), []);
    assert.throws(() => recruitmentWorkspace(denied, department.id), /unavailable/);
    assert.equal(moduleDetail(denied, department.id).tools.some(({ id }) => id === "recruitment"), false);
    assert.equal(moduleDetail(denied, department.id).objects.some(({ id }) => id === "recruitment-candidates"), false);
  }
  const id = randomUUID(); const roleInput = { id, revision: 0, draft: sampleRecruitmentRole };
  saveRecruitmentRole(recruiter, department.id, roleInput);
  assert.equal(saveRecruitmentRole(recruiter, department.id, roleInput).id, id);
  assert.throws(() => publicRecruitmentRoles(department.id), /unavailable/);
  assert.throws(() => publicRecruitmentRole(department.id, id), /unavailable/);
  const details = { name: "Fictional Candidate", email: "candidate@fixture.invalid", headline: "People Partner", location: "Sydney",
    summary: "Fictional candidate background for a synthetic application.", experience: "Fictional project and team experience." };
  const application = { id: randomUUID(), version: 1, details, consent: true, website: "" };
  assert.throws(() => submitRecruitmentApplication(department.id, id, application), /unavailable/);
  assert.throws(() => publishRecruitmentRole(recruiter, department.id, id, 1), /unavailable/);
  publishRecruitmentRole(owner, department.id, id, 1);
  assert.equal(publicRecruitmentRole(department.id, id).version, 1);
  assert.throws(() => publishRecruitmentRole(owner, department.id, id, 1), /changed/);

  const design = { ...defaultRecruitmentDesign("Fictional Studio"), accent: "navy" as const };
  saveRecruitmentDesign(recruiter, department.id, { revision: 0, design, publish: false });
  assert.notEqual(publicRecruitmentRole(department.id, id).design.brandName, design.brandName);
  assert.equal(recruitmentDesign(recruiter, department.id).draft.brandName, design.brandName);
  assert.throws(() => saveRecruitmentDesign(recruiter, department.id, { revision: 1, design, publish: true }), /unavailable/);
  saveRecruitmentDesign(owner, department.id, { revision: 1, design, publish: true });
  assert.equal(publicRecruitmentRole(department.id, id).design.accent, "navy");
  assert.throws(() => saveRecruitmentDesign(owner, department.id, { revision: 1, design, publish: true }), /changed/);
  const repeated = { ...design, sections: [design.sections[0], design.sections[0], design.sections[2]] };
  assert.equal(validRecruitmentDesign(repeated), null);
  assert.equal(validRecruitmentDesign({ ...design, profileSections: [design.profileSections[0], design.profileSections[0], design.profileSections[2]] }), null);
  assert.throws(() => saveRecruitmentDesign(owner, department.id, { revision: 2, design: repeated, publish: true }), /three distinct/);
  assert.equal(validRecruitmentDesign({ ...design, html: "<script>bad</script>" }), null);

  assert.throws(() => submitRecruitmentApplication(department.id, id, { ...application, consent: false }), /consent/);
  assert.throws(() => submitRecruitmentApplication(department.id, id, { ...application, website: "bot.invalid" }), /consent/);
  assert.deepEqual(submitRecruitmentApplication(department.id, id, application), { received: true });
  assert.deepEqual(submitRecruitmentApplication(department.id, id, application), { received: true });
  // A repeated email gets the same generic receipt and cannot overwrite a profile.
  assert.deepEqual(submitRecruitmentApplication(department.id, id, { ...application, id: randomUUID(), details: { ...details, name: "Changed name" } }), { received: true });
  assert.equal(recruitmentWorkspace(recruiter, department.id).candidates.length, 1);
  assert.equal(recruitmentCandidate(recruiter, department.id, application.id).candidate.name, details.name);
  assert.equal(Object.getPrototypeOf(recruitmentCandidate(recruiter, department.id, application.id).candidate), Object.prototype);
  assert.ok(db().prepare("SELECT consent_at FROM recruitment_candidates WHERE id = ?").get(application.id)!.consent_at);
  const publicData = JSON.stringify(publicRecruitmentRoles(department.id));
  assert.doesNotMatch(publicData, /Fictional Candidate|candidate@fixture|candidateId|input_hash|revision|created_by/);
  for (const denied of [admin, hrMember, outsider]) {
    assert.throws(() => recruitmentCandidate(denied, department.id, application.id), /unavailable/);
    assert.throws(() => addRecruitmentCandidate(denied, department.id, { id: randomUUID(), roleId: id, details }), /unavailable/);
    assert.throws(() => updateRecruitmentCandidate(denied, department.id, application.id, { revision: 1, stage: "interview", nextStep: "", nextDate: "", note: "Reviewed by a person." }), /unavailable/);
  }
  assert.throws(() => recruitmentCandidate(owner, other.id, application.id), /unavailable/);
  updateRecruitmentCandidate(recruiter, department.id, application.id, { revision: 1, stage: "review", nextStep: "Arrange a conversation", nextDate: "2027-01-14", note: "Candidate confirmed availability." });
  assert.throws(() => updateRecruitmentCandidate(recruiter, department.id, application.id, { revision: 1, stage: "hired", nextStep: "", nextDate: "", note: "Stale decision." }), /changed/);
  assert.equal(recruitmentCandidate(recruiter, department.id, application.id).events[0].actorName, recruiter.name);
  setDomainMember(owner, department.id, recruiter.id, null);
  assert.throws(() => recruitmentCandidate(recruiter, department.id, application.id), /unavailable/);
  assert.deepEqual(recruitmentDepartments(recruiter), []);
  setDomainMember(owner, department.id, recruiter.id, "admin");

  saveRecruitmentRole(recruiter, department.id, { id, revision: 2, draft: { ...sampleRecruitmentRole, title: "Updated public role" } });
  assert.equal(publicRecruitmentRole(department.id, id).role.title, sampleRecruitmentRole.title);
  publishRecruitmentRole(owner, department.id, id, 3);
  assert.equal(publicRecruitmentRole(department.id, id).version, 2);
  assert.equal(recruitmentCandidate(recruiter, department.id, application.id).role.title, sampleRecruitmentRole.title);
  assert.throws(() => submitRecruitmentApplication(department.id, id, { ...application, id: randomUUID(), details: { ...details, email: "new@fixture.invalid" } }), /updated/);
  publishRecruitmentRole(owner, department.id, id, 4, true);
  assert.equal(publicRecruitmentRoles(department.id).roles.length, 0);
  assert.throws(() => publicRecruitmentRole(department.id, id), /unavailable/);
  assert.deepEqual(submitRecruitmentApplication(department.id, id, application), { received: true });
  assert.throws(() => submitRecruitmentApplication(department.id, id, { ...application, id: randomUUID(), details: { ...details, email: "after-close@fixture.invalid" } }), /unavailable/);
  setDepartmentTool(owner, { domainId: department.id, templateId: "recruitment", installed: false });
  assert.throws(() => recruitmentWorkspace(recruiter, department.id), /unavailable/);
  assert.throws(() => publicRecruitmentRole(department.id, id), /unavailable/);
  install();
  assert.equal(recruitmentCandidate(recruiter, department.id, application.id).candidate.stage, "review");
  assert.equal(recruitmentRole(owner, department.id, id).accepting, 0);
  assert.equal(resourcePermissions(owner, department.id, admin.id).resources.find(({ id }) => id === "recruitment")?.checks[0].result, "Denied");
});
