import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { addVariance, approveFinanceVersion, assignVariance, createFinanceVersion, decideSpend, financeDetail,
  financeDepartments, importLedger, installFinance, reconcileSpend, requestSpend, resolveVariance, signClose,
  submitFinanceVersion } from "../src/lib/finance";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { moduleDetail } from "../src/lib/module-setup";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee" = "employee") {
  const email = `${name}@finance.invalid`;
  createAccount({ email, name, role, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("Finance tools share governed objects and keep an auditable month-end path", () => {
  const owner = account("finance-owner", "function_owner");
  const admin = account("finance-admin");
  const member = account("finance-member");
  const outsider = account("finance-outsider");
  const domain = createDomain(owner, "Finance");
  setDomainMember(owner, domain.id, admin.id, "admin");
  setDomainMember(owner, domain.id, member.id, "user");
  assert.throws(() => installFinance(member, domain.id), /unavailable/);
  assert.equal(installFinance(admin, domain.id).changed, true);
  assert.equal(installFinance(admin, domain.id).changed, false);
  assert.equal(financeDepartments(member).length, 1);
  assert.equal(financeDepartments(outsider).length, 0);
  assert.equal(moduleDetail(outsider, domain.id).tools.length, 0);
  assert.throws(() => financeDetail(outsider, domain.id), /unavailable/);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM module_tools WHERE domain_id = ?").get(domain.id) as { n: number }).n, 5);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM module_objects WHERE domain_id = ?").get(domain.id) as { n: number }).n, 4);

  const ledger = "journal,period,account,cost_center,description,debit,credit\nJ1,2026-11,Travel,OPS,Trip,100,0\nJ1,2026-11,Cash,OPS,Payment,0,100";
  assert.throws(() => importLedger(member, domain.id, "ledger.csv", ledger), /unavailable/);
  assert.throws(() => importLedger(admin, domain.id, "bad.csv", ledger.replace("0,100", "0,90")), /balance/);
  assert.equal(importLedger(admin, domain.id, "ledger.csv", ledger).count, 2);
  assert.throws(() => importLedger(admin, domain.id, "ledger.csv", ledger), /already been imported/);
  assert.throws(() => importLedger(admin, domain.id, "ledger-copy.csv", `${ledger}\n`), /journal reference/);

  const budget = createFinanceVersion(admin, domain.id, "budget", "Plan v1",
    "period,account,cost_center,amount\n2026-11,Travel,OPS,90\n2026-11,Cash,OPS,-90\n2026-11,Supplies,OPS,50");
  assert.throws(() => approveFinanceVersion(member, domain.id, budget.id), /unavailable/);
  assert.throws(() => approveFinanceVersion(admin, domain.id, budget.id), /Submit a draft/);
  submitFinanceVersion(admin, domain.id, budget.id);
  approveFinanceVersion(admin, domain.id, budget.id);
  assert.throws(() => approveFinanceVersion(admin, domain.id, budget.id), /Submit a draft/);
  const forecast = createFinanceVersion(admin, domain.id, "forecast", "Outlook v1",
    "period,account,cost_center,amount\n2026-11,Travel,OPS,110");
  submitFinanceVersion(admin, domain.id, forecast.id);
  approveFinanceVersion(admin, domain.id, forecast.id);
  const alternate = createFinanceVersion(member, domain.id, "budget", "Plan v2",
    "period,account,cost_center,amount\n2026-11,Travel,OPS,95");
  assert.equal(financeDetail(member, domain.id, "2026-11", alternate.id).planComparison.find((line) => line.account === "Travel")?.difference, 500);
  assert.throws(() => submitFinanceVersion(outsider, domain.id, alternate.id), /unavailable/);
  submitFinanceVersion(member, domain.id, alternate.id);
  const view = financeDetail(member, domain.id, "2026-11");
  assert.equal(view.comparison.find((line) => line.account === "Travel")?.variance, 1000);
  assert.equal(view.comparison.find((line) => line.account === "Travel")?.forecast, 11000);

  const spend = requestSpend(member, domain.id, { title: "Team supplies", period: "2026-11", account: "Supplies",
    costCenter: "OPS", amount: "25.50", reason: "Customer meeting" });
  assert.throws(() => decideSpend(member, domain.id, spend, "approved", "Within plan"), /unavailable/);
  assert.throws(() => signClose(admin, domain.id, "2026-11", "Reviewed month"), /pending spend/);
  decideSpend(admin, domain.id, spend, "approved", "Within plan");
  assert.throws(() => decideSpend(admin, domain.id, spend, "approved", "Again"), /no longer awaiting/);
  const excess = requestSpend(member, domain.id, { title: "Excess supplies", period: "2026-11", account: "Supplies",
    costCenter: "OPS", amount: "30", reason: "Additional materials" });
  assert.equal(financeDetail(member, domain.id).spends.find((item) => item.id === excess)?.available, 2450);
  assert.throws(() => decideSpend(admin, domain.id, excess, "approved", "Over plan"), /exceeds the remaining budget/);
  decideSpend(admin, domain.id, excess, "declined", "Over plan");
  assert.throws(() => signClose(admin, domain.id, "2026-11", "Reviewed month"), /Match approved spend/);
  const posted = "journal,period,account,cost_center,description,debit,credit\nJ2,2026-11,Supplies,OPS,Materials,25.50,0\nJ2,2026-11,Cash,OPS,Payment,0,25.50";
  importLedger(admin, domain.id, "posted.csv", posted);
  assert.throws(() => reconcileSpend(member, domain.id, spend, "J2"), /unavailable/);
  assert.throws(() => reconcileSpend(admin, domain.id, spend, "J1"), /must match/);
  reconcileSpend(admin, domain.id, spend, "J2");
  assert.equal(financeDetail(member, domain.id).spends.find((item) => item.id === spend)?.postedJournal, "J2");
  const variance = addVariance(member, domain.id, { period: "2026-11", account: "Travel", costCenter: "OPS",
    note: "Trips cost more than planned" });
  assert.throws(() => signClose(admin, domain.id, "2026-11", "Reviewed month"), /open variances/);
  assert.throws(() => assignVariance(member, domain.id, variance, admin.id), /unavailable/);
  assert.throws(() => assignVariance(admin, domain.id, variance, outsider.id), /Choose a member/);
  assignVariance(admin, domain.id, variance, admin.id);
  assert.throws(() => resolveVariance(member, domain.id, variance, "Invoice checked"), /assigned to you/);
  resolveVariance(admin, domain.id, variance, "Invoice checked against travel policy");
  assert.equal(financeDetail(member, domain.id).variances.find((item) => item.id === variance)?.resolutionNote,
    "Invoice checked against travel policy");
  signClose(admin, domain.id, "2026-11", "Reviewed month");
  assert.equal(financeDetail(member, domain.id, "2026-11").closes[0].budgetVersionId, budget.id);
  assert.throws(() => importLedger(admin, domain.id, "later.csv", ledger.replaceAll("J1", "J2")), /signed period/);
  assert.throws(() => requestSpend(member, domain.id, { title: "Late", period: "2026-11", account: "Travel",
    costCenter: "OPS", amount: "5", reason: "Too late" }), /signed off/);
  assert.throws(() => addVariance(member, domain.id, { period: "2026-11", account: "Travel", costCenter: "OPS",
    note: "Late note" }), /signed off/);
});

test("Finance work follows the reporting period and a signed month keeps its recorded plans", () => {
  const owner = account("finance-period-owner", "function_owner");
  const outsider = account("finance-period-outsider");
  const domain = createDomain(owner, "Financial reporting");
  installFinance(owner, domain.id);
  importLedger(owner, domain.id, "periods.csv", [
    "journal,period,account,cost_center,description,debit,credit",
    "A1,2026-10,Travel,OPS,Trip,100,0",
    "A1,2026-10,Cash,OPS,Payment,0,100",
    "B1,2026-11,Travel,OPS,Trip,80,0",
    "B1,2026-11,Cash,OPS,Payment,0,80",
  ].join("\n"));
  const budget = createFinanceVersion(owner, domain.id, "budget", "Recorded plan",
    "period,account,cost_center,amount\n2026-10,Travel,OPS,90");
  submitFinanceVersion(owner, domain.id, budget.id);
  approveFinanceVersion(owner, domain.id, budget.id);
  signClose(owner, domain.id, "2026-10", "October reviewed");

  const forecast = createFinanceVersion(owner, domain.id, "forecast", "Later forecast",
    "period,account,cost_center,amount\n2026-10,Travel,OPS,95\n2026-11,Travel,OPS,88");
  submitFinanceVersion(owner, domain.id, forecast.id);
  approveFinanceVersion(owner, domain.id, forecast.id);
  const dimension = { period: "2026-11", account: "Travel", costCenter: "OPS" };
  const request = requestSpend(owner, domain.id, { ...dimension, title: "November travel", amount: "20", reason: "Upcoming visit" });
  const variance = addVariance(owner, domain.id, { ...dimension, note: "Fewer trips this month" });

  const signed = financeDetail(owner, domain.id, "2026-10", forecast.id);
  assert.equal(signed.budgetId, budget.id);
  assert.equal(signed.forecastId, undefined);
  assert.equal(signed.hasForecastLines, false);
  assert.equal(signed.hasSelectedLines, true);
  assert.deepEqual(signed.spends, []);
  assert.deepEqual(signed.variances, []);

  const active = financeDetail(owner, domain.id, "2026-11");
  assert.equal(active.hasForecastLines, true);
  assert.equal(active.hasBudgetLines, false);
  assert.deepEqual(active.spends.map(({ id }) => id), [request]);
  assert.deepEqual(active.variances.map(({ id }) => id), [variance]);
  assert.throws(() => financeDetail(outsider, domain.id, "2026-11"), /unavailable/);
});
