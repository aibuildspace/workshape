import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { analyzeFinanceLedger } from "../src/lib/ai-finance-ledger";
import { aiModelRoute, defaultAiModel } from "../src/lib/ai-model-routing";
import { getAiApiKey } from "../src/lib/ai-provider";
import { db } from "../src/lib/db";
import { devProfile } from "../src/lib/dev-profiles";
import { suggestDocumentRegistryDetails } from "../src/lib/document-registry-ai";
import { addLedgerVariance, addVariance, approveFinanceVersion, assignVariance, createFinanceVersion, decideSpend,
  financeDetail, importLedger, reconcileSpend, resolveVariance, signClose, submitFinanceVersion } from "../src/lib/finance";
import { changeLifecycleTask, createLifecyclePlan, lifecyclePlanDetail, lifecycleWorkspace } from "../src/lib/hr-lifecycle";
import { suggestLifecycleChecklist } from "../src/lib/hr-lifecycle-ai";
import { starterChecklists } from "../src/lib/hr-lifecycle-fields";
import { setDepartmentTool } from "../src/lib/module-setup";
import { operationsWorkspace, saveResourceChange } from "../src/lib/operations-tools";
import { runWorkspaceSkill } from "../src/lib/skill-run";
import { actionWorkspace, addDocumentVersion, changeTeamAction, reviewDocumentVersion, workDate } from "../src/lib/team-tools";
import { changeHandoff, incidentHandoff, stockHandoffs } from "../src/lib/tool-handoffs";
import { listAssignedWork } from "../src/lib/work-queue";
import { caseDetail, createDomain, decideCase, editableProcess, listCases, listDomains, saveDefinition, setAppTemplateInstalled,
  setDomainMember, submitRequest } from "../src/lib/workflow";
import { saveWorkplaceChange, workplaceWorkspace } from "../src/lib/workplace-tools";
import { workspaceSkill } from "../src/lib/workspace-skills";

let stage = "Initialisation";
const step = (name: string) => { stage = name; console.log(name); };
const day = (offset: number) => workDate(new Date(Date.now() + offset * 86400000));
const signal = () => AbortSignal.timeout(45000);
const profiles = () => ({ owner: devProfile("admin"), manager: devProfile("manager"), hr: devProfile("hr"), employee: devProfile("employee") });
const manual: string[] = [];

// Never silently count a manual substitute as a successful AI check.
async function draft<T>(name: string, run: () => Promise<T>, fallback: T) {
  step(name);
  try {
    return await run();
  } catch {
    manual.push(name);
    console.warn("Using manual input for this step.");
    return fallback;
  }
}

async function seed() {
  const { owner, manager, hr, employee } = profiles();
  const { id: ops } = createDomain(owner, "Demo Operations");
  const { id: people } = createDomain(owner, "Demo People");
  const { id: finance } = createDomain(owner, "Demo Finance");
  setDomainMember(owner, ops, manager.id, "admin");
  setDomainMember(owner, ops, employee.id, "user");
  setDomainMember(owner, people, hr.id, "admin");
  setDomainMember(owner, people, manager.id, "user");
  setDomainMember(owner, finance, employee.id, "user");
  for (const templateId of ["document-registry", "document-review", "knowledge-base", "asset-register", "resource-bookings",
    "service-desk", "action-tracker", "stock-control", "supplier-directory"])
    setDepartmentTool(owner, { templateId, domainId: ops, installed: true });
  setDepartmentTool(owner, { templateId: "employee-lifecycle", domainId: people, installed: true });
  setDepartmentTool(owner, { templateId: "finance-suite", domainId: finance, installed: true });

  const guide = ["Starter kit pickup procedure. Reference: KIT-042. Category: Operations. Review this document on " + day(90) + ".",
    "When HR confirms a new starter, the coordinator books the training room.",
    "Issue a laptop and record its tag and holder in the asset register.",
    "Confirm collection with HR. If an adapter fails, report an incident to Operations."];
  const text = guide.join("\n");
  const file = new File([text], "starter-kit.txt", { type: "text/plain" });
  const metadata = await draft("Registry metadata", async () => {
    const { suggestion } = await suggestDocumentRegistryDetails(manager, ops, file, signal());
    assert.equal(suggestion.referenceCode, "KIT-042");
    assert.equal(suggestion.reviewDueDate, day(90));
    return { title: suggestion.title ?? "Starter kit pickup", referenceCode: suggestion.referenceCode,
      reviewDueDate: suggestion.reviewDueDate, description: suggestion.description ?? "" };
  }, { title: "Starter kit pickup", referenceCode: "KIT-042", reviewDueDate: day(90), description: "" });
  const doc = addDocumentVersion(manager, ops, { documentId: null, expectedVersion: null, ...metadata, category: "Operations",
    ownerId: manager.id, text, filename: file.name, mediaType: file.type, bytes: Buffer.from(text) });
  assert.ok(listAssignedWork(manager, listCases(manager)).some(row => row.id === "document-" + doc.id));
  const source = { kind: "document", toolId: "document-review", domainId: ops, documentId: doc.id, version: doc.version } as const;
  reviewDocumentVersion(owner, ops, { documentId: doc.id, version: doc.version, decision: "approved", note: "Verified the pickup steps." });
  const skill = workspaceSkill("procedure")!;
  const sections = await draft("Procedure worksheet", async () => {
    const result = await runWorkspaceSkill(manager, { skillId: skill.id, version: skill.version, source }, signal());
    assert.ok(result.sections.every(s => s.text && s.evidence.some(e => text.includes(e.quote))));
    const proposed = result.sections.map(s => s.text).join(" ");
    assert.match(proposed, /laptop/i);
    assert.doesNotMatch(proposed, /acknowledg|approval|reply|response from HR/i);
    return result.sections.map(s => s.text);
  }, guide.slice(1));
  sections[0] = "KIT-042 · " + sections[0];
  const worksheet = { operation: "save-worksheet", requestId: randomUUID(), toolId: source.toolId, documentId: doc.id,
    version: doc.version, skillId: skill.id, skillVersion: skill.version, sections, title: "Starter kit pickup", topic: "Operations" };
  const article = saveWorkplaceChange(manager, ops, worksheet);
  assert.deepEqual(saveWorkplaceChange(manager, ops, worksheet), article);
  const before = workplaceWorkspace(employee, ops, "knowledge-base");
  assert.ok(before.workplace === "knowledge-base" && !before.articles.length);
  saveWorkplaceChange(manager, ops, { operation: "publish", id: article.id, expectedRevision: 1 });
  const published = workplaceWorkspace(employee, ops, "knowledge-base");
  assert.ok(published.workplace === "knowledge-base" && published.articles[0].live);
  const instructions = published.articles[0].live;
  assert.match(instructions.body, /KIT-042/);

  const tasks = await draft("On-site onboarding", async () =>
    (await suggestLifecycleChecklist(hr, people, { kind: "onboarding", arrangement: "onsite" }, signal())).tasks,
    [...starterChecklists.onboarding]);
  const plan = createLifecyclePlan(hr, people, { id: randomUUID(), kind: "onboarding", employeeId: employee.id,
    targetDate: day(1), tasks: [...tasks.map(t => ({ ...t, assigneeId: hr.id })),
      { title: instructions.title + " · KIT-042", offset: 0, assigneeId: manager.id }] });
  const form = setAppTemplateInstalled(owner, { templateId: "service-requests", domainId: ops, installed: true,
    processId: null, expectedRevision: null });
  saveDefinition(owner, { ...editableProcess(owner, form.id), responderId: manager.id }, true);
  const pickup = submitRequest(employee, { processId: form.id, version: 1, requestKey: randomUUID(), answers: {
    request_type: "Service request", urgency: "Normal", summary: instructions.title, impact: "One person",
    details: "Arrange a training room and laptop for collection under KIT-042.", date: day(1) } });
  const pickupEvent = caseDetail(manager, pickup.id).events.at(-1)!.id;
  const preparing = decideCase(manager, pickup.id, pickupEvent, "start", "Arranging pickup.").eventId;
  const room = saveWorkplaceChange(manager, ops, { operation: "add-resource", name: "Training room", location: "Depot" });
  const booking = { operation: "book", id: room.id, expectedRevision: 1, day: day(1), start: "10:00", end: "11:00", title: instructions.title };
  saveWorkplaceChange(manager, ops, booking);
  assert.throws(() => saveWorkplaceChange(employee, ops, booking), /overlap/);
  const asset = saveResourceChange(manager, ops, { operation: "register", name: "Starter laptop", tag: "LT-042", location: "Depot" });
  saveResourceChange(manager, ops, { operation: "issue", id: asset.id, expectedRevision: 1, holderId: employee.id, dueDate: day(90) });
  decideCase(manager, pickup.id, preparing, "resolve", "LT-042 issued. Collection confirmed with HR.");
  for (const { id, revision, assigneeId } of lifecyclePlanDetail(hr, people, plan).tasks)
    changeLifecycleTask(assigneeId === manager.id ? manager : hr, people, { id, revision, action: "complete" });

  step("Service incident and adapter test");
  const request = { processId: form.id, version: 1, requestKey: randomUUID(), answers: { request_type: "Incident",
    urgency: "High", summary: "Laptop adapter failed", details: "The LT-042 adapter failed at pickup.", impact: "One person" } };
  const ticket = submitRequest(employee, request);
  assert.deepEqual(submitRequest(employee, request), { id: ticket.id, created: false });
  const desk = operationsWorkspace(manager, ops, "service-desk");
  assert.ok(desk.toolId === "service-desk" && desk.cases.some(row => row.id === ticket.id && row.needsAction));
  const event = caseDetail(manager, ticket.id).events.at(-1)!.id;
  const started = decideCase(manager, ticket.id, event, "start", "Checking a replacement.").eventId;
  assert.throws(() => decideCase(manager, ticket.id, event, "resolve", "Stale update"));
  const incident = incidentHandoff(manager, ticket.id)!;
  const followup = changeHandoff(manager, { operation: "review", source: incident.source, reviewId: null,
    fields: { title: "Test a spare adapter", details: "Check power and display.", assigneeId: employee.id, dueDate: day(1) } });
  assert.equal(actionWorkspace(employee, ops).actions.length, 0);
  const assign = { operation: "confirm", source: incident.source, reviewId: followup.draft!.reviewId };
  const assigned = changeHandoff(manager, assign);
  assert.deepEqual(changeHandoff(manager, assign), assigned);
  const [action] = actionWorkspace(employee, ops).actions;
  assert.ok(listAssignedWork(employee, listCases(employee)).some(row => row.id === "action-" + action.id));
  const item = saveWorkplaceChange(manager, ops, { operation: "add-item", name: "USB adapters", code: "ADP-1",
    quantity: 3, reorderLevel: 2, location: "Stores", unit: "adapters" });
  const use = { operation: "use", id: item.id, expectedRevision: 1, quantity: 1, note: "Replacement for pickup kit" };
  saveWorkplaceChange(employee, ops, use);
  assert.throws(() => saveWorkplaceChange(employee, ops, use));
  changeTeamAction(employee, ops, { id: action.id, operation: "complete", expectedRevision: 1, assigneeId: null, note: "Power and display work." });
  decideCase(manager, ticket.id, started, "resolve", "Replacement adapter tested successfully.");

  step("Replenishment, spend approval and reconciliation");
  const stock = workplaceWorkspace(manager, ops, "stock-control");
  assert.ok(stock.workplace === "stock-control");
  const [low] = stock.items;
  assert.equal(low.quantity, low.reorderLevel);
  saveResourceChange(manager, ops, { operation: "add-supplier", name: "Fictional Hardware", category: "Accessories",
    contact: "orders@example.invalid", reviewDate: day(60) });
  const suppliers = operationsWorkspace(manager, ops, "supplier-directory");
  assert.ok(suppliers.toolId === "supplier-directory");
  const supplier = suppliers.suppliers[0].name;
  const period = day(0).slice(0, 7);
  const dimensions = { period, account: "SUPPLIES", costCenter: "OPS" };
  const budget = createFinanceVersion(employee, finance, "budget", "Operations supplies",
    `period,account,cost_center,amount\n${period},SUPPLIES,OPS,500\n${period},CASH,OPS,-500\n`);
  submitFinanceVersion(employee, finance, budget.id);
  approveFinanceVersion(owner, finance, budget.id);
  const stockSource = { kind: "stock", domainId: ops, id: low.id, version: low.revision };
  const purchase = changeHandoff(employee, { operation: "review", source: stockSource, reviewId: null,
    fields: { financeId: finance, ...dimensions, title: "Replenish " + low.name, amount: "300",
      reason: "10 units of " + low.code + " from " + supplier + " at 30 each." } });
  assert.equal(stockHandoffs(employee, ops).saved[low.id].draft?.reviewId, purchase.draft!.reviewId);
  assert.equal(financeDetail(owner, finance, period).spends.length, 0);
  const submit = { operation: "confirm", source: stockSource, reviewId: purchase.draft!.reviewId };
  const submitted = changeHandoff(employee, submit);
  assert.deepEqual(changeHandoff(employee, submit), submitted);
  const spend = financeDetail(owner, finance, period).spends[0].id;
  decideSpend(owner, finance, spend, "approved", "Within approved supplies budget.");
  importLedger(owner, finance, "posted.csv", `journal,period,account,cost_center,description,debit,credit
J1,${period},SUPPLIES,OPS,Adapters,300,0
J1,${period},CASH,OPS,Payment,0,300\n`);
  const close = () => signClose(owner, finance, period, "Matched the adapter purchase and reviewed unspent budget.");
  assert.throws(close, /Match approved spend/);
  reconcileSpend(owner, finance, spend, "J1");
  saveWorkplaceChange(manager, ops, { operation: "receive", id: low.id, expectedRevision: low.revision, quantity: 10,
    note: "Counted 10 from " + supplier + " · J1" });

  const scope = { ...dimensions, comparison: "budget" };
  const proposal = await draft("Ledger investigation", async () => {
    const result = await analyzeFinanceLedger(owner, finance, { ...scope,
      question: "Compare supplies spending with budget. Propose an investigation note for this difference." }, signal());
    assert.equal(result.status, "answered");
    const [row] = result.evidence;
    assert.deepEqual([row.actual, row.comparison, row.variance], [30000, 50000, -20000]);
    assert.ok(row.varianceDraft);
    return row.varianceDraft;
  }, null);
  const note = proposal?.note || "Check the remaining 200 against outstanding supply orders.";
  const variance = proposal ? addLedgerVariance(owner, finance, { ...scope, requestId: randomUUID(), fingerprint: proposal.fingerprint, note })
    : addVariance(owner, finance, { ...dimensions, note });
  assignVariance(owner, finance, variance, employee.id);
  assert.throws(close, /Resolve open variances/);
  resolveVariance(employee, finance, variance, "Ten units received. No outstanding orders for the remaining 200.");
  close();
}

function child(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url), ...args], {
    stdio: "inherit", env: { ...process.env, OPENAI_API_KEY: "", WORKSHAPE_JEV_API_KEY: "", ...env },
  });
  return result.status ?? 1;
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--verify") {
    const dir = args[1];
    assert.match(dir, /^data\/workflows\/run-[a-z0-9]{6}$/i);
    process.env.WORKSHAPE_DB = dir + "/workshape.sqlite";
    assert.ok(existsSync(process.env.WORKSHAPE_DB));
    verify(dir);
    return;
  }
  if (args[0] === "--seed") {
    mkdirSync("data/workflows", { recursive: true, mode: 0o700 });
    const dir = mkdtempSync("data/workflows/run-");
    process.env.WORKSHAPE_DB = dir + "/workshape.sqlite";
    step("Preparing " + dir);
    await seed();
    db().exec("PRAGMA wal_checkpoint(TRUNCATE)");
    db().close();
    writeFileSync(dir + "/run.json", JSON.stringify({ manual, offline: args.includes("--offline"), handoffs: true }));
    process.exitCode = child(["--verify", dir]);
    return;
  }
  if (args.length && args.join() !== "--offline") {
    console.log("Use npm run ai:workflows [-- --offline | --verify data/workflows/run-XXXXXX]");
    return;
  }
  if (args.includes("--offline")) {
    process.exitCode = child(["--seed", "--offline"]);
    return;
  }
  const key = getAiApiKey();
  if (!key) {
    console.error("Configure OpenAI or use --offline to check manual recovery.");
    process.exitCode = 1;
    return;
  }
  process.exitCode = child(["--seed"], { OPENAI_API_KEY: key, OPENAI_MODEL: defaultAiModel(),
    OPENAI_FAST_MODEL: aiModelRoute("fast").model, OPENAI_REASONING_MODEL: aiModelRoute("reasoning").model });
}

function verify(dir: string) {
  step("Reopening " + dir + " in a new process");
  const run: { manual: string[]; offline: boolean; handoffs?: boolean } = JSON.parse(readFileSync(dir + "/run.json", "utf8"));
  assert.equal(db().prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
  assert.deepEqual(db().prepare("PRAGMA foreign_key_check").all(), []);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM ai_provider_settings").get()?.n, 0);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM dev_profiles").get()?.n, 4);
  const { owner, manager, employee, hr } = profiles();
  const domains = new Map(listDomains().map(d => [d.name, d.id]));
  const ops = domains.get("Demo Operations")!, people = domains.get("Demo People")!, finance = domains.get("Demo Finance")!;
  const readers = workplaceWorkspace(employee, ops, "knowledge-base");
  const editors = workplaceWorkspace(manager, ops, "knowledge-base");
  assert.ok(readers.workplace === "knowledge-base" && editors.workplace === "knowledge-base");
  assert.equal(editors.articles.length, 1);
  const [article] = editors.articles;
  assert.ok("source" in article && article.source?.current);
  assert.equal(article.source.filename, "starter-kit.txt");
  assert.equal(article.source.version, 1);
  assert.equal("source" in readers.articles[0], false);
  assert.match(readers.articles[0].live!.body, /KIT-042/);
  assert.equal(readers.articles[0].live!.body, article.live!.body);
  const [plan] = lifecycleWorkspace(hr, people).plans;
  assert.equal(plan.status, "completed");
  assert.equal(plan.total, plan.completed);
  assert.ok(plan.total > 1);
  const schedule = workplaceWorkspace(manager, ops, "resource-bookings");
  assert.ok(schedule.workplace === "resource-bookings" && schedule.bookings.length === 1);
  assert.equal(schedule.bookings[0].title, article.live!.title);
  const issued = operationsWorkspace(manager, ops, "asset-register");
  assert.ok(issued.toolId === "asset-register" && issued.assets[0].holder === employee.name);
  assert.equal(issued.assets[0].tag, "LT-042");
  const desk = operationsWorkspace(employee, ops, "service-desk");
  assert.ok(desk.toolId === "service-desk");
  assert.deepEqual(desk.cases.map(row => row.type).sort(), ["Incident", "Service request"]);
  for (const row of desk.cases) {
    assert.equal(row.status, "resolved");
    assert.deepEqual(caseDetail(manager, row.id).events.map(e => e.kind), ["Submitted", "Work started", "Resolved"]);
    assert.throws(() => caseDetail(owner, row.id), /unavailable/);
  }
  assert.equal(actionWorkspace(employee, ops).actions[0].status, "done");
  const stock = workplaceWorkspace(manager, ops, "stock-control");
  assert.ok(stock.workplace === "stock-control");
  assert.deepEqual(stock.items[0].movements.map(m => m.balance), [12, 2, 3]);
  assert.equal(stock.items[0].quantity, 12);
  const suppliers = operationsWorkspace(manager, ops, "supplier-directory");
  assert.ok(suppliers.toolId === "supplier-directory");
  const accounts = financeDetail(owner, finance);
  const [spend] = accounts.spends, [variance] = accounts.variances;
  assert.ok(spend.reason.includes(suppliers.suppliers[0].name));
  assert.equal(spend.amount, 30000);
  assert.equal(spend.postedJournal, "J1");
  if (run.handoffs) {
    assert.equal(accounts.spends.length, 1);
    const actions = actionWorkspace(manager, ops).actions;
    assert.equal(actions.length, 1);
    const action = db().prepare("SELECT case_id FROM team_handoffs WHERE action_id = ? AND fields IS NULL").get(actions[0].id);
    assert.equal(action?.case_id, desk.cases.find(row => row.type === "Incident")?.id);
    assert.ok(incidentHandoff(manager, String(action?.case_id))?.saved.href?.endsWith(actions[0].id));
    assert.ok(stockHandoffs(employee, ops).saved[stock.items[0].id].href?.endsWith("#spend-" + spend.id));
  }
  assert.ok(variance.resolutionNote && variance.status === "resolved");
  assert.equal(accounts.closes[0].budgetVersionId, accounts.versions[0].id);
  assert.equal(accounts.closes[0].period, spend.period);
  if (!run.manual.includes("Ledger investigation")) {
    assert.deepEqual([variance.source?.actual, variance.source?.baseline, variance.source?.variance], [30000, 50000, -20000]);
  }
  const calls = db().prepare("SELECT model, prompt_version, status, duration_ms FROM ai_activities ORDER BY rowid").all();
  assert.equal(calls.length, 4);
  const successes = calls.filter(c => c.status === "succeeded").length;
  if (run.offline) {
    assert.equal(successes, 0);
    assert.equal(run.manual.length, 4);
  }
  const report = [
    "# Daywide workflow check",
    "This local simulation used four fictional profiles in Demo Operations, Demo People and Demo Finance. Approvals, receipt, handoffs and elapsed time were simulated. The script coordinates the tools through Daywide operations. No external orders or messages were sent.",
    "## Verified after reopening SQLite",
    "| Journey | Saved result |\n|---|---|\n" + [
      "| Document review → Knowledge base | One published KIT-042 procedure. Administrators can trace it to starter-kit.txt v1. Readers receive the published article only. |",
      `| Onboarding → Service desk → booking and assets | ${plan.completed} of ${plan.total} tasks completed. One training room booking. LT-042 issued to the employee. Pickup request resolved. |`,
      "| Incident → Action tracker → stock | Incident resolved and replacement tested. Both tickets retain submission, start and resolution events. |",
      `| Stock → supplier → Finance | 3 adapters initially, 2 after replacement, 12 after receipt. Spend of 300 matched to J1 against a budget of 500. Variance resolved and ${spend.period} signed off. |`,
    ].join("\n"),
    ...(run.handoffs ? ["The responder and stock user each saved and confirmed a private draft. No action or spend request existed until confirmation. Retrying each confirmation preserved one linked result."] : []),
    "Integrity and foreign keys passed. No provider credential was stored. The non-participating owner could not read the tickets. During the run, retries preserved one article and one incident, the room conflict and stale updates failed, and month-end sign-off was blocked until reconciliation and variance resolution.",
    "## AI checks",
    "| Prompt version | Model | Activity | Milliseconds |\n|---|---|---|---:|\n" + calls.map(c =>
      `| ${c.prompt_version} | ${c.model} | ${c.status} | ${c.duration_ms} |`).join("\n"),
    run.manual.length ? "Manual inputs were used for " + run.manual.join(", ") + "." :
      "All four AI results passed the sample checks. Source quotes and financial comparisons were checked against the fixture. This does not establish general accuracy.",
    "## Explore locally",
    `Run \`WORKSHAPE_DB=${dir}/workshape.sqlite npm run dev -- --port 3100\` from the repository. Use the Manager profile for Operations, Employee for tickets, HR reviewer for onboarding and Admin for Finance. Run \`npm run ai:workflows -- --verify ${dir}\` to repeat the checks without calling AI. Editing the sample may change the expected results.`,
  ];
  writeFileSync(dir + "/report.md", report.join("\n\n") + "\n");
  console.log(`Verified persisted workflows. ${successes}/4 successful AI activities. See ${dir}/report.md`);
  if (!run.offline && (successes !== 4 || run.manual.length)) process.exitCode = 1;
}

main().catch((error: unknown) => {
  const line = error instanceof Error ? error.stack?.match(/workflow-check\.ts:(\d+)/)?.[1] : undefined;
  console.error(`Check failed at ${stage} (workflow-check.ts line ${line ?? "unknown"}).`);
  process.exitCode = 1;
});
