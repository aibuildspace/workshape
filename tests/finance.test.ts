import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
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
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM module_tools WHERE domain_id = ?").get(domain.id) as { n: number }).n, 5);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM module_objects WHERE domain_id = ?").get(domain.id) as { n: number }).n, 4);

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
  const variance = addVariance(member, domain.id, { period: "2026-11", account: "Travel", costCenter: "OPS",
    note: "Trips cost more than planned" });
  assert.equal(financeDetail(member, domain.id).variances.find(({ id }) => id === variance)?.source, null);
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
