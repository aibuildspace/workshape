import { test as base, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { accountByEmail, createAccount, type Role } from "../../src/lib/accounts";
import { createDomain, setDomainMember } from "../../src/lib/workflow";
import { approveWorkspaceTemplate } from "../../src/lib/module-setup";
import { connectPayroll } from "../../src/lib/payroll";
import { setRecruitmentToolRole } from "../../src/lib/tool-roles";
import { workDate } from "../../src/lib/team-tools";

function seed() {
  const suffix = randomUUID().slice(0, 8);
  const password = "Fictional browser test password 2026";
  const person = (name: string, role: Role = "employee") => {
    const email = `${name.toLowerCase()}-${suffix}@browser.invalid`;
    createAccount({ name: `${name} ${suffix}`, email, role, password });
    return accountByEmail(email)!;
  };
  const owner = person("Owner", "function_owner"), hr = person("HR", "hr"), finance = person("Finance"),
    worker = person("Worker"), recruiter = person("Recruiter"), manager = person("Manager", "manager"), outsider = person("Outsider");
  const people = createDomain(owner, `People ${suffix}`), money = createDomain(owner, `Finance ${suffix}`), ops = createDomain(owner, `Operations ${suffix}`);
  setDomainMember(owner, people.id, hr.id, "admin");
  setDomainMember(owner, money.id, finance.id, "admin");
  setDomainMember(owner, ops.id, hr.id, "admin");
  for (const department of [people, money, ops]) setDomainMember(owner, department.id, worker.id, "user");
  for (const user of [recruiter, manager]) setDomainMember(owner, people.id, user.id, "user");
  for (const [templateId, domainId] of [["employee-lifecycle", people.id], ["payroll-handoff", people.id],
    ["recruitment", people.id], ["finance-suite", money.id], ["document-review", ops.id], ["document-registry", ops.id], ["action-tracker", ops.id]]) {
    approveWorkspaceTemplate(owner, { templateId, domainId, newDomainName: "", proposalId: null });
  }
  setRecruitmentToolRole(owner, people.id, { userId: recruiter.id, role: "recruiter", revision: 0 });
  setRecruitmentToolRole(owner, people.id, { userId: manager.id, role: "hiring_manager", revision: 0 });
  connectPayroll(owner, people.id, { financeId: money.id, reviewerId: finance.id, revision: 0 });
  return { owner, hr, finance, worker, recruiter, manager, outsider, people, money, ops, password, suffix };
}
type Workspace = ReturnType<typeof seed>;
export const test = base.extend<{ workspace: Workspace; signIn: (actor: Workspace["owner"]) => Promise<Page> }>({
  workspace: async ({}, use) => { await use(seed()); },
  signIn: async ({ browser, workspace, baseURL }, use) => {
    const contexts = [] as Awaited<ReturnType<typeof browser.newContext>>[];
    await use(async (actor) => {
      const context = await browser.newContext({ baseURL });
      contexts.push(context);
      const page = await context.newPage();
      await page.goto("/login");
      await page.getByRole("textbox", { name: "Email", exact: true }).fill(actor.email);
      await page.getByLabel("Password", { exact: true }).fill(workspace.password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).not.toHaveURL(/\/login/);
      return page;
    });
    for (const context of contexts) await context.close();
  },
});
export { expect };
export async function openTool(page: Page, name: string, department: string) {
  await page.goto("/tools");
  await page.getByRole("link", { name: `${name} in ${department}`, exact: true }).click();
}
export const upload = (name: string, text: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(text) });
export function dateAfter(days = 0) {
  const date = new Date(`${workDate()}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
