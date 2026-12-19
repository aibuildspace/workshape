import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { financeToolCatalog } from "../src/lib/finance";
import { financialReport, saveReportingAccounts } from "../src/lib/finance-reports";
import { exportFinancialReport } from "../src/lib/finance-report-export";
import ExcelJS from "exceljs";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { addLedgerVariance, addVariance, approveFinanceVersion, assignVariance, createFinanceVersion, decideSpend, financeDetail,
  financeDepartments, financeLedgerEvidence, financeLedgerPostings, importLedger, installFinance, ledgerVarianceFingerprint,
  ledgerVarianceSource, reconcileSpend, requestSpend, resolveVariance, signClose,
  submitFinanceVersion, uploadFinanceFile } from "../src/lib/finance";
import { ledgerHeaders, planHeaders } from "../src/lib/finance-file";
import { financeExampleCsv, financeUploadDefinition } from "../src/lib/finance-file-template";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { moduleDetail } from "../src/lib/module-setup";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee" = "employee") {
  const email = `${name}@finance.invalid`;
  createAccount({ email, name, role, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("Finance readiness distinguishes a plan-only period from zero-net ledger entries", () => {
  const owner = account("readiness-owner", "function_owner");
  const member = account("readiness-member");
  const domain = createDomain(owner, "Finance readiness");
  setDomainMember(owner, domain.id, member.id, "user");
  installFinance(owner, domain.id);
  const budget = createFinanceVersion(owner, domain.id, "budget", "Ready budget",
    "period,account,cost_center,amount\n2026-11,Travel,OPS,50");
  submitFinanceVersion(owner, domain.id, budget.id);
  approveFinanceVersion(owner, domain.id, budget.id);
  const planOnly = financeDetail(member, domain.id, "2026-11");
  assert.equal(planOnly.hasBudgetLines, true);
  assert.equal(planOnly.hasActualLines, false);
  importLedger(owner, domain.id, "zero-net.csv",
    "journal,period,account,cost_center,description,debit,credit\nZERO,2026-11,Travel,OPS,Entry,10,0\nZERO,2026-11,Travel,OPS,Reversal,0,10");
  const zeroNet = financeDetail(member, domain.id, "2026-11");
  assert.equal(zeroNet.hasActualLines, true);
  assert.equal(zeroNet.comparison[0].actual, 0);
  assert.equal(financeDetail(member, domain.id, "2026-12").hasActualLines, false);
});

test("downloadable Finance examples import through the governed upload operations", async () => {
  const owner = account("example-owner", "function_owner");
  const member = account("example-member");
  const domain = createDomain(owner, "Finance examples");
  setDomainMember(owner, domain.id, member.id, "user");
  installFinance(owner, domain.id);
  const period = "2027-02";
  const ledger = new File([financeExampleCsv("ledger", period)], "example-ledger.csv");
  await assert.rejects(uploadFinanceFile(member, domain.id, "ledger", ledger, ""), /unavailable/);
  assert.equal((await uploadFinanceFile(owner, domain.id, "ledger", ledger, "")).count, 2);
  const plan = new File([financeExampleCsv("budget", period)], "example-budget.csv");
  const budget = await uploadFinanceFile(member, domain.id, "budget", plan, "Example budget");
  submitFinanceVersion(member, domain.id, budget.id);
  approveFinanceVersion(owner, domain.id, budget.id);
  const forecast = await uploadFinanceFile(member, domain.id, "forecast",
    new File([financeExampleCsv("forecast", period)], "example-forecast.csv"), "Example forecast");
  const detail = financeDetail(member, domain.id, period);
  assert.equal(detail.comparison.find(({ account }) => account === "TRAVEL")?.actual, 10000);
  assert.equal(detail.comparison.find(({ account }) => account === "TRAVEL")?.budget, 10000);
  assert.equal(detail.versions.find(({ id }) => id === forecast.id)?.basedOn, budget.id);
  assert.throws(() => financeExampleCsv("ledger", "2027-13"), /valid reporting period/);
});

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
  assert.equal(financeDetail(member, domain.id, "2026-11").hasActualLines, false);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM module_tools WHERE domain_id = ?").get(domain.id) as { n: number }).n, 6);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM module_objects WHERE domain_id = ?").get(domain.id) as { n: number }).n, 5);

  const ledger = "journal,period,account,cost_center,description,debit,credit\nJ1,2026-11,Travel,OPS,Trip,100,0\nJ1,2026-11,Cash,OPS,Payment,0,100";
  assert.throws(() => importLedger(member, domain.id, "ledger.csv", ledger), /unavailable/);
  assert.throws(() => importLedger(admin, domain.id, "bad.csv", ledger.replace("0,100", "0,90")), /balance/);
  assert.equal(importLedger(admin, domain.id, "ledger.csv", ledger).count, 2);
  assert.equal(financeDetail(member, domain.id, "2026-11").hasActualLines, true);
  assert.equal(financeDetail(member, domain.id, "2026-12").hasActualLines, false);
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
  const review = { period: "2026-11", account: "Travel", costCenter: "OPS", note: "Check the fare" };
  assert.throws(() => addVariance(member, domain.id, { ...review, account: "Travle" }), /unmatched/);
  assert.throws(() => addVariance(member, domain.id, { ...review, journal: "J2", confirmUnmatched: "yes" }), /journal reference/);
  assert.throws(() => addVariance(outsider, domain.id, review), /unavailable/);
  const variance = addVariance(member, domain.id, { ...review, journal: "J1",
    note: "Trips cost more than planned" });
  const saved = financeDetail(member, domain.id).variances.find(({ id }) => id === variance);
  assert.equal(saved?.journal, "J1");
  assert.equal(saved?.source?.variance, 1000);
  assert.equal(financeDetail(admin, domain.id).outstanding?.open, 1);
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
  assert.equal(financeLedgerEvidence(owner, domain.id, { ...dimension, period: "2026-10", comparison: "forecast" }).evidence[0].comparison, null);
  assert.equal(financeLedgerEvidence(owner, domain.id, { ...dimension, comparison: "forecast" }).evidence[0].variance, -800);
  assert.throws(() => financeDetail(outsider, domain.id, "2026-11"), /unavailable/);
});

test("ledger analysis scopes figures and postings, preserves missing comparisons and caps evidence", () => {
  const owner = account("ledger-owner", "function_owner");
  const member = account("ledger-member");
  const outsider = account("ledger-outsider");
  const domain = createDomain(owner, "Ledger analysis test");
  const other = createDomain(owner, "Other ledger test");
  setDomainMember(owner, domain.id, member.id, "user");
  installFinance(owner, domain.id);
  installFinance(owner, other.id);
  const headers = ledgerHeaders.join(",");
  importLedger(owner, domain.id, "analysis.csv", [headers,
    "P1,2026-12,0100,North,Prior delivery,60,0",
    "P1,2026-12,Cash,North,Prior payment,0,60",
    "P2,2027-01,0100,North,Delivery,80,0",
    "P2,2027-01,Cash,North,Payment,0,80",
    "P3,2027-01,0100,South,Other delivery,11,0",
    "P3,2027-01,Cash,South,Other payment,0,11",
    ...Array.from({ length: 25 }, (_, i) => `P4,2027-01,A${i},North,Batch line,1,0`),
    "P4,2027-01,Cash,North,Batch payment,0,25",
  ].join("\n"));
  importLedger(owner, other.id, "private.csv", [headers,
    "P2,2027-01,0100,North,Other department delivery,1000,0",
    "P2,2027-01,Cash,North,Other department payment,0,1000",
  ].join("\n"));
  const budget = createFinanceVersion(owner, domain.id, "budget", "Approved plan",
    "period,account,cost_center,amount\n2027-01,0100,North,0\n2027-01,Planned,North,12");
  submitFinanceVersion(owner, domain.id, budget.id);
  approveFinanceVersion(owner, domain.id, budget.id);
  const scope = { period: "2027-01", account: "0100", costCenter: "North" };
  const range = { ...scope, start: "2026-12" };
  assert.deepEqual(financeLedgerPostings(member, domain.id, range).rows.map(row => row.period), ["2026-12", "2027-01"]);
  assert.throws(() => financeLedgerPostings(member, domain.id, { ...range, start: "2027-02" }), /valid ledger period/);
  assert.throws(() => financeLedgerPostings(member, domain.id, { ...range, journal: "P2" }), /single journal month/);
  assert.throws(() => financeLedgerPostings(outsider, domain.id, range), /unavailable/);
  const previous = financeLedgerEvidence(member, domain.id, { ...scope, comparison: "previous" });
  assert.equal(previous.basisPeriod, "2026-12");
  assert.deepEqual(previous.evidence, [{ reference: "L1", account: "0100", costCenter: "North",
    actual: 8000, comparison: 6000, variance: 2000 }]);
  assert.equal(financeLedgerEvidence(member, domain.id, { ...scope, comparison: "budget" }).evidence[0].comparison, 0);
  assert.equal(financeLedgerEvidence(member, domain.id, { ...scope, comparison: "budget", account: "Planned" }).evidence[0].actual, 0);
  const missing = financeLedgerEvidence(member, domain.id, { ...scope, costCenter: "South", comparison: "budget" });
  assert.equal(missing.evaluatedMissingComparison, true);
  assert.equal(missing.evidence[0].variance, null);
  assert.equal(financeDetail(member, domain.id, scope.period).comparison.find(({ costCenter }) => costCenter === "South")?.variance, null);
  const broad = financeLedgerEvidence(member, domain.id, { period: scope.period, comparison: "budget" });
  assert.equal(broad.scopeCount, 30);
  assert.equal(broad.evidence.length, 20);
  assert.deepEqual(broad, financeLedgerEvidence(member, domain.id, { period: scope.period, comparison: "budget" }));
  const firstPage = financeLedgerPostings(member, domain.id, { period: scope.period });
  assert.equal(firstPage.rows.length, 25);
  assert.notEqual(firstPage.next, null);
  const secondPage = financeLedgerPostings(member, domain.id, { period: scope.period, after: firstPage.next! });
  assert.equal(secondPage.rows.length, 5);
  assert.equal(secondPage.next, null);
  assert.equal(new Set([...firstPage.rows, ...secondPage.rows].map(({ id }) => id)).size, 30);
  assert.deepEqual(financeLedgerPostings(member, domain.id, scope).rows.map(({ description }) => description), ["Delivery"]);
  assert.deepEqual(financeLedgerPostings(member, domain.id, { period: scope.period, journal: "P2" }).rows.map(({ account }) => account),
    ["0100", "Cash"]);
  assert.throws(() => financeLedgerPostings(outsider, domain.id, scope), /unavailable/);
  assert.throws(() => financeLedgerEvidence(member, other.id, { ...scope, comparison: "previous" }), /unavailable/);
});

test("only current, authorized ledger evidence can open an idempotent variance review", () => {
  const owner = account("variance-owner", "function_owner");
  const member = account("variance-member");
  const outsider = account("variance-outsider");
  const domain = createDomain(owner, "Variance handoff test");
  setDomainMember(owner, domain.id, member.id, "user");
  installFinance(owner, domain.id);
  const period = "2026-11";
  const scope = { period, comparison: "budget" as const, account: "Travel", costCenter: "West" };
  const addPosting = (journal: string, amount: number) => importLedger(owner, domain.id, `${journal}.csv`, [
    ledgerHeaders.join(","), `${journal},${period},Travel,West,Delivery,${amount},0`, `${journal},${period},Cash,West,Payment,0,${amount}`,
  ].join("\n"));
  addPosting("R1", 100);
  const budget = createFinanceVersion(owner, domain.id, "budget", "Travel plan",
    `period,account,cost_center,amount\n${period},Travel,West,80`);
  submitFinanceVersion(owner, domain.id, budget.id);
  approveFinanceVersion(owner, domain.id, budget.id);
  const currentSource = () => {
    const comparison = financeLedgerEvidence(member, domain.id, scope);
    return ledgerVarianceSource(scope.comparison, comparison, comparison.evidence[0])!;
  };
  const original = currentSource();
  const request = { ...scope, requestId: randomUUID(), note: "Compare the invoice dates with the reporting month.",
    fingerprint: ledgerVarianceFingerprint(domain.id, scope, original) };
  assert.throws(() => addLedgerVariance(outsider, domain.id, request), /unavailable/);
  assert.throws(() => addLedgerVariance(member, domain.id, { ...request, costCenter: "East" }), /comparison changed/);
  assert.throws(() => addLedgerVariance(member, domain.id, { ...request, fingerprint: "0".repeat(64) }), /comparison changed/);
  assert.deepEqual(financeDetail(member, domain.id, period).variances, []);
  const id = addLedgerVariance(member, domain.id, request);
  assert.equal(addLedgerVariance(member, domain.id, request), id);
  assert.throws(() => addLedgerVariance(member, domain.id, { ...request, note: "Changed after save." }), /already saved/);
  let records = financeDetail(member, domain.id, period).variances;
  assert.equal(records.length, 1);
  assert.equal(records[0].assigneeId, member.id);
  assert.equal(records[0].note, request.note);
  assert.deepEqual(records[0].source, { comparison: "budget", basisPeriod: period, planVersionId: budget.id,
    actual: 10000, baseline: 8000, variance: 2000 });

  addPosting("R2", 10);
  const next = { ...request, requestId: randomUUID() };
  assert.throws(() => addLedgerVariance(member, domain.id, next), /comparison changed/);
  const refreshed = { ...next, fingerprint: ledgerVarianceFingerprint(domain.id, scope, currentSource()) };
  const second = addLedgerVariance(member, domain.id, refreshed);
  records = financeDetail(member, domain.id, period).variances;
  assert.equal(records.find((record) => record.id === second)?.source?.actual, 11000);
  assert.equal(records.find((record) => record.id === id)?.source?.actual, 10000);
  assert.throws(() => resolveVariance(outsider, domain.id, id, "Invoice reviewed."), /unavailable/);
  resolveVariance(member, domain.id, id, "Invoice reviewed.");
  resolveVariance(member, domain.id, second, "Second posting reviewed.");
  signClose(owner, domain.id, period, "Both figures reviewed.");
  assert.throws(() => addLedgerVariance(member, domain.id, { ...refreshed, requestId: randomUUID() }), /signed off/);
  assert.equal(addLedgerVariance(member, domain.id, refreshed), second);
  assert.equal(financeDetail(member, domain.id, period).events.filter((event) => event.action === "opened").length, 2);
});

test("finance uploads read XLSX and TSV using the same ledger and plan checks as CSV", async () => {
  const owner = account("upload-owner", "function_owner");
  const admin = account("upload-admin");
  const member = account("upload-member");
  const outsider = account("upload-outsider");
  const domain = createDomain(owner, "Financial file uploads");
  setDomainMember(owner, domain.id, admin.id, "admin");
  setDomainMember(owner, domain.id, member.id, "user");
  installFinance(admin, domain.id);

  async function asExcel(workbook: ExcelJS.Workbook, name: string) {
    return new File([await workbook.xlsx.writeBuffer()], name);
  }
  const ledger = new ExcelJS.Workbook();
  ledger.addWorksheet("Summary").addRow(["Fictional reporting file"]);
  const postingSheet = ledger.addWorksheet("Postings");
  const periodCell = new Date("2026-11-15T00:00:00Z");
  postingSheet.addRows([
    ledgerHeaders, ["XL1", periodCell, "0100", "OPS", "Office supplies", 25.5],
    ["XL1", periodCell, "0200", "OPS", "Cash", null, 25.5],
  ]);
  const ledgerFile = await asExcel(ledger, "ledger.XLSX");
  await assert.rejects(uploadFinanceFile(member, domain.id, "ledger", ledgerFile, ""), /unavailable/);
  assert.equal((await uploadFinanceFile(admin, domain.id, "ledger", ledgerFile, "")).count, 2);
  assert.ok(financeUploadDefinition("ledger").extensions.includes(ledgerFile.name.split(".").at(-1)!.toLowerCase()));
  assert.equal(financeDetail(member, domain.id, "2026-11").comparison.find(({ account }) => account === "0100")?.actual, 2550);
  const copy = new File([[ledgerHeaders.join("\t"), "XL1\t2026-11\t0100\tOPS\t\"Office\tsupplies\"\t25.50\t",
    "XL1\t2026-11\t0200\tOPS\tCash\t\t25.50"].join("\r\n")], "duplicate.tsv");
  await assert.rejects(uploadFinanceFile(admin, domain.id, "ledger", copy, ""), /journal reference/);
  const bad = new File([ledgerHeaders.join(",") + "\nBad,2026-11,0100,OPS,Office supplies,25.50,0"], "unbalanced.csv");
  await assert.rejects(uploadFinanceFile(admin, domain.id, "ledger", bad, ""), /balance/);
  assert.equal(financeDetail(admin, domain.id, "2026-11").imports.length, 1);

  const budget = new File([Buffer.from("\ufeff" + planHeaders.join("\t") + "\r\n2026-11\t0100\tOPS\t40.25", "utf16le")], "plan.tsv");
  await assert.rejects(uploadFinanceFile(outsider, domain.id, "budget", budget, "Office plan"), /unavailable/);
  const draft = await uploadFinanceFile(member, domain.id, "budget", budget, "Office plan");
  assert.ok(financeUploadDefinition("budget").extensions.includes(budget.name.split(".").at(-1)!));
  assert.equal(financeDetail(member, domain.id, "2026-11").versions.find(({ id }) => id === draft.id)?.status, "draft");
  assert.throws(() => approveFinanceVersion(admin, domain.id, draft.id), /Submit a draft/);
  submitFinanceVersion(member, domain.id, draft.id);
  approveFinanceVersion(admin, domain.id, draft.id);
  assert.equal(financeDetail(member, domain.id, "2026-11").comparison.find(({ account }) => account === "0100")?.budget, 4025);

  const forecast = new ExcelJS.Workbook();
  const forecastSheet = forecast.addWorksheet("Forecast");
  forecastSheet.addRows([planHeaders, [periodCell, "0100", "OPS", { formula: "20+20", result: 40 }]]);
  await assert.rejects(uploadFinanceFile(member, domain.id, "forecast", await asExcel(forecast, "forecast.xlsx"), "Forecast"), /formula/);
  forecastSheet.getCell("D2").value = 40;
  const forecastFile = await asExcel(forecast, "forecast.xlsx");
  const forecastDraft = await uploadFinanceFile(member, domain.id, "forecast", forecastFile, "Forecast");
  assert.equal(financeDetail(member, domain.id, "2026-11").versions.find(({ id }) => id === forecastDraft.id)?.basedOn, draft.id);
  forecast.addWorksheet("Duplicate").addRows([planHeaders, [periodCell, "0100", "OPS", 50]]);
  await assert.rejects(uploadFinanceFile(member, domain.id, "forecast", await asExcel(forecast, "ambiguous.xlsx"), "Forecast"),
    /exactly one visible worksheet/);
  assert.equal(financeDetail(member, domain.id, "2026-11").versions.length, 2);
});

test("Financial reports reconcile opening balances, unclosed earnings, non-cash costs and cash transfers",async () => {
  const owner=account("report-owner","function_owner"), admin=account("report-admin"), member=account("report-reader");
  const outsider=account("report-outsider");
  const {id}=createDomain(owner,"Report testing");
  setDomainMember(owner,id,admin.id,"admin");
  setDomainMember(owner,id,member.id,"user");
  installFinance(owner,id);
  const q={start:"2026-10",period:"2026-11"};
  const read=(report:string,extra={})=>financialReport(member,id,{report,...q,...extra});
  assert.match(read("trial").issues[0],/No ledger/);
  const postings=[
    ["OPEN","2026-09","Bank","Capital",1000],["PRIOR","2026-09","Bank","Sales",50],
    ["SALE","2026-10","Bank","Sales",500],["ACCRUAL","2026-10","Wages","Accrued",200],
    ["PAY","2026-11","Accrued","Bank",180],["BUY","2026-11","Equipment","Bank",120],
    ["LOAN","2026-11","Bank","Debt",250],["TRANSFER","2026-11","Petty","Bank",150],
    ["FUTURE","2026-12","Wages","Bank",9999],
  ];
  importLedger(admin,id,"test.csv",[ledgerHeaders.join(","),...postings.flatMap(([journal,period,dr,cr,total])=>[
    [journal,period,dr,"OPS","Debit",total,0].join(","),[journal,period,cr,"OPS","Credit",0,total].join(",")])].join("\n"));
  const value=(report:string,label:string,extra={})=>{
    const result=read(report,extra);
    assert.deepEqual(result.issues,[]);
    return result.rows.find(r=>r.label===label)!.values;
  };
  assert.deepEqual(value("trial","Total"),[105000,105000,140000,140000,182000,182000]);
  assert.deepEqual(value("ledger","Bank"),[105000,75000,45000,135000]);
  assert.match(read("profit").issues[0],/Classify/);
  assert.throws(()=>read("cash",{center:"OPS"}),/Check/);
  assert.throws(()=>read("ledger",{period:"2026-01"}),/Check/);
  await assert.rejects(exportFinancialReport(member,id,{...q,report:"balance"},"pdf"),/warnings/);
  const changes=[
    ["Bank","cash",""],["Petty","cash",""],["Sales","income","operating"],["Wages","expense",""],
    ["Capital","equity","financing"],["Debt","liability","financing"],["Equipment","asset","investing"],
    ["Accrued","liability","operating"],
  ].map(([account,category,activity])=>({account,category,activity,label:"",group:account==="Wages"?"People":"",subgroup:""}));
  const input={revision:0,changes};
  assert.throws(()=>saveReportingAccounts(member,id,input),/unavailable/);
  assert.throws(()=>saveReportingAccounts(admin,id,{...input,changes:[changes[0],changes[0]]}),/once/);
  assert.throws(()=>saveReportingAccounts(admin,id,{...input,changes:[{...changes[0],account:"Fake"}]}),/once/);
  assert.equal(saveReportingAccounts(admin,id,input),1);
  assert.throws(()=>saveReportingAccounts(admin,id,input),/changed/);
  assert.deepEqual(read("profit").accounts,[]);
  assert.deepEqual(value("profit","People"),[20000]);
  assert.deepEqual(value("profit","Net profit / (loss)"),[30000]);
  assert.deepEqual(value("balance","Unclosed earnings"),[5000,35000]);
  assert.deepEqual(value("balance","Total assets"),[105000,162000]);
  assert.deepEqual(value("balance","Liabilities and equity"),[105000,162000]);
  assert.deepEqual(value("cash","Operating"),[32000]);
  assert.deepEqual(value("cash","Investing"),[-12000]);
  assert.deepEqual(value("cash","Financing"),[25000]);
  assert.deepEqual(value("cash","Closing cash"),[150000]);
  assert.equal(saveReportingAccounts(admin,id,{revision:1,changes:[{...changes[7],activity:""}]}),2);
  assert.match(read("cash").issues[0],/Accrued/);
  assert.deepEqual(value("cash","Net change in cash",{chart:"1"}),[45000]);
  const query={...q,report:"cash",chart:"1"};
  const excel=await exportFinancialReport(member,id,query,"xlsx");
  const workbook=new ExcelJS.Workbook();
  await workbook.xlsx.load(excel.bytes.buffer);
  const sheet=workbook.worksheets[0];
  assert.equal(sheet.getCell("A1").value,"Cash flow");
  assert.equal(sheet.getRow(sheet.rowCount).getCell(2).value,1500);
  const pdf=await exportFinancialReport(member,id,query,"pdf");
  assert.equal(Buffer.from(pdf.bytes).subarray(0,5).toString(),"%PDF-");
  const forged={...outsider,role:"function_owner" as const};
  assert.throws(()=>financialReport(forged,id,query),/unavailable/);
  assert.equal(financeToolCatalog(forged).some(t=>t.domain.id===id),false);
  await assert.rejects(exportFinancialReport(forged,id,query,"pdf"),/unavailable/);
  setDomainMember(owner,id,member.id,null);
  assert.throws(()=>read("ledger"),/unavailable/);
  await assert.rejects(exportFinancialReport(member,id,query,"xlsx"),/unavailable/);
  db().prepare("DELETE FROM module_tools WHERE domain_id=? AND tool_id='finance-reports'").run(id);
  assert.throws(()=>financialReport(admin,id,query),/unavailable/);
  assert.throws(()=>saveReportingAccounts(admin,id,input),/unavailable/);
  assert.equal(financeToolCatalog(admin).some(t=>t.id==="finance-reports" && t.domain.id===id),false);
  installFinance(owner,id);
  assert.equal(financialReport(admin,id,query).revision,1);
});

test("Cost breakdown reconciles both hierarchies, refunds, unknown centres and prior versions", async () => {
  const owner = account("cost-owner","function_owner"), admin = account("cost-admin");
  const reader = account("cost-reader"), outsider = account("cost-outsider");
  const {id} = createDomain(owner,"Cost reporting");
  setDomainMember(owner,id,admin.id,"admin");
  setDomainMember(owner,id,reader.id,"user");
  installFinance(owner,id);
  importLedger(admin,id,"costs.csv",[
    ledgerHeaders.join(","),
    "PRE,2026-09,Travel,A,Earlier,999,0","PRE,2026-09,Bank,A,Earlier,0,999",
    "J1,2026-10,Travel,A,Journey,200,0","J1,2026-10,Bank,A,Payment,0,200",
    "J2,2026-11,Travel,B,Journey,100,0","J2,2026-11,Bank,B,Payment,0,100",
    "J3,2026-11,Travel,A,Refund,0,50","J3,2026-11,Bank,A,Receipt,50,0",
    "J4,2026-11,Hiring,C,Training,40,0","J4,2026-11,Bank,C,Payment,0,40",
    "J5,2026-11,Sales,A,Income,0,400","J5,2026-11,Bank,A,Receipt,400,0",
  ].join("\n"));
  const q = {report:"costs",start:"2026-10",period:"2026-11"};
  const read = (extra={}) => financialReport(reader,id,{...q,...extra});
  assert.match(read().issues[0],/Classify/);
  await assert.rejects(exportFinancialReport(reader,id,q,"xlsx"),/warnings/);
  const changes = [["Travel","expense"],["Bank","cash"],["Sales","income"],["Hiring","expense"]]
    .map(([account,category])=>({account,category,label:"",group:account==="Travel"?"Operations":"",subgroup:"",activity:""}));
  saveReportingAccounts(admin,id,{revision:0,changes});
  const centers = ["A","B"].map(center=>({center,label:"Team "+center,team:"Delivery",division:center==="A"?"East":"West"}));
  const update = {revision:1,changes:[],centers};
  assert.throws(()=>saveReportingAccounts(reader,id,update),/unavailable/);
  assert.throws(()=>saveReportingAccounts(admin,id,{...update,centers:[centers[0],centers[0]]}),/once/);
  assert.throws(()=>saveReportingAccounts(admin,id,{...update,centers:[{...centers[0],center:"FOREIGN"}]}),/once/);
  assert.throws(()=>saveReportingAccounts(admin,id,{...update,centers:[{...centers[0],division:""}]}),/division/);
  assert.equal(saveReportingAccounts(admin,id,update),2);
  assert.throws(()=>saveReportingAccounts(admin,id,update),/changed/);
  const org = read(), category = read({breakdown:"category"});
  assert.deepEqual(org.issues,[]);
  assert.deepEqual(org.rows.at(-1)?.values,[34000,5000,29000]);
  assert.deepEqual(category.rows.at(-1)?.values,org.rows.at(-1)?.values);
  assert.deepEqual(read({report:"profit"}).rows.find(r=>r.label==="Expenses")?.values,[29000]);
  assert.deepEqual(org.rows.filter(r=>r.label==="Delivery").map(r=>r.values[2]),[15000,10000]);
  assert.deepEqual(org.rows.find(r=>r.label==="Unassigned division")?.values,[4000,0,4000]);
  assert.deepEqual(category.rows.find(r=>r.label==="Operations")?.values,[30000,5000,25000]);
  assert.deepEqual(read({center:"A"}).rows.at(-1)?.values,[20000,5000,15000]);
  assert.deepEqual(read({chart:"1"}).rows[0].values,[34000,5000,29000]);
  assert.deepEqual(read({chart:"1"}).centerRules,[]);
  assert.throws(()=>read({report:"cash",breakdown:"category"}),/Check/);
  assert.throws(()=>read({breakdown:"unknown"}),/Check/);
  assert.throws(()=>financialReport(outsider,id,q),/unavailable/);
  await assert.rejects(exportFinancialReport(outsider,id,q,"pdf"),/unavailable/);
  const file = await exportFinancialReport(reader,id,{...q,breakdown:"category",center:"A"},"xlsx");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.bytes.buffer);
  const sheet = book.worksheets[0];
  assert.equal(sheet.getCell("A5").value,"Category / cost centre");
  assert.equal(sheet.lastRow?.getCell(4).value,150);
  assert.equal(saveReportingAccounts(admin,id,{revision:2,changes:[changes[0]]}),3);
  assert.deepEqual(read().centerRules,centers);
  db().prepare("DELETE FROM module_tools WHERE domain_id=? AND tool_id='finance-reports'").run(id);
  assert.throws(()=>read(),/unavailable/);
  assert.throws(()=>saveReportingAccounts(admin,id,{...update,revision:3}),/unavailable/);
});

test("Executive dashboard uses signed budgets, keeps budget-only lines and withholds incomplete variances", async () => {
  const owner = account("dashboard-owner","function_owner"), member = account("dashboard-member");
  const outsider = account("dashboard-outsider");
  const {id} = createDomain(owner,"Dashboard");
  installFinance(owner,id);
  setDomainMember(owner,id,member.id,"user");
  importLedger(owner,id,"expenses.csv",[
    ledgerHeaders.join(","),
    "OLD,2025-12,Travel,A,Travel,150,0","OLD,2025-12,Bank,A,Bank,0,150",
    "J1,2026-01,Travel,A,Travel,200,0","J1,2026-01,Bank,A,Bank,0,200",
    "J2,2026-01,Travel,B,Travel,50,0","J2,2026-01,Bank,B,Bank,0,50",
    "J3,2026-01,Travel,A,Refund,0,20","J3,2026-01,Bank,A,Bank,20,0",
  ].join("\n"));
  const approve = (label:string,lines:string[]) => {
    const version = createFinanceVersion(owner,id,"budget",label,["period,account,cost_center,amount",...lines].join("\n"));
    submitFinanceVersion(owner,id,version.id);
    approveFinanceVersion(owner,id,version.id);
  };
  approve("Initial",["2025-12,Travel,A,160"]);
  signClose(owner,id,"2025-12","Checked expenses");
  approve("Revised",["2025-12,Travel,A,999","2026-01,Travel,A,0","2026-01,Training,C,40","2026-02,Training,C,10"]);
  // The open month must pick the last approval even if both timestamps coincide.
  db().prepare("UPDATE finance_versions SET approved_at = ? WHERE domain_id = ? AND status = 'approved'")
    .run("2026-01-01T00:00:00.000Z",id);
  createFinanceVersion(owner,id,"budget","Unapproved","period,account,cost_center,amount\n2026-01,Other,D,99");
  const q = {report:"dashboard",start:"2026-01",period:"2026-01"};
  const read = (extra={})=>financialReport(member,id,{...q,...extra});
  assert.match(read().issues[0],/Training/);
  assert.deepEqual(read().centers,["A","B","C"]);
  assert.doesNotMatch(JSON.stringify(read()),/Unapproved|Other/);
  saveReportingAccounts(owner,id,{revision:0,changes:["Travel","Training","Bank"].map(account=>({
    account,label:"",category:account==="Bank"?"cash":"expense",group:"",subgroup:"",activity:"",
  })),centers:[{center:"C",division:"West",team:"",label:"Training team"}]});
  const report = read(), trend = report.trend!;
  assert.equal(trend.length,6);
  assert.equal(trend[0].period,"2025-08");
  assert.deepEqual(trend[0].values,[null,null,null]);
  assert.equal(trend[4].signed,true);
  assert.deepEqual(trend[4].values,[15000,16000,-1000]);
  assert.equal(trend[5].unbudgeted,1);
  assert.deepEqual(trend[5].values,[23000,4000,null]);
  assert.deepEqual(report.rows.at(-1)?.values,trend[5].values);
  assert.deepEqual(read({center:"A"}).rows.at(-1)?.values,[18000,0,18000]);
  assert.deepEqual(read({center:"B"}).rows.at(-1)?.values,[5000,null,null]);
  assert.deepEqual(read({center:"C"}).rows.at(-1)?.values,[0,4000,-4000]);
  assert.deepEqual(read({breakdown:"category"}).rows.at(-1)?.values,trend[5].values);
  assert.deepEqual(read({start:"2026-02",period:"2026-02"}).rows.at(-1)?.values,[null,1000,null]);
  assert.throws(()=>read({start:"2025-12"}),/Check/);
  assert.throws(()=>financialReport(outsider,id,q),/unavailable/);
  await assert.rejects(exportFinancialReport(outsider,id,q,"xlsx"),/unavailable/);
  const file = await exportFinancialReport(member,id,q,"xlsx");
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(file.bytes.buffer);
  const sheet = book.worksheets[0];
  assert.equal(sheet.lastRow?.getCell(4).value,"—");
  assert.equal(sheet.getRow(sheet.rowCount-1).getCell(3).value,160);
  assert.equal(sheet.getRow(sheet.rowCount-1).getCell(4).value,-10);
});
