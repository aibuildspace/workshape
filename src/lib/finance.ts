import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, joinOrStartTransaction, transaction } from "./db";
import { delimitedFinanceRows, ledgerHeaders, planHeaders, readFinanceFile, type FinanceUploadKind } from "./finance-file";
import { ledgerComparisonKeys, type LedgerAnalysisScope, type LedgerEvidence, type LedgerPosting, type LedgerPostings,
  type LedgerPostingScope, type LedgerScope, type LedgerVarianceSource } from "./finance-ledger-types";
import { canManageDomain, canReadDomain, WorkflowError } from "./workflow";
import { installationManifest, libraryToolManifest } from "./tool-manifests";
import { financeToolIds } from "./tool-adapters";

const financeBundle = installationManifest("finance-suite")!;
const financeTools = financeBundle.toolIds;
const financeObjects = financeBundle.objectIds;
const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const codeSchema = z.string().trim().min(1).max(80);
const noteSchema = z.string().trim().min(4).max(2000);
export const financeLedgerScopeSchema = z.object({ period: periodSchema, account: codeSchema.optional(), costCenter: codeSchema.optional() });
export const financeLedgerQuestionSchema = financeLedgerScopeSchema.extend({
  comparison: z.enum(ledgerComparisonKeys), question: z.string().trim().min(1).max(600),
}).strict();
export const financeLedgerPostingsSchema = financeLedgerScopeSchema.extend({
  start: periodSchema.optional(), journal: codeSchema.optional(),
  after: z.string().regex(/^[1-9]\d{0,15}$/).transform(Number).pipe(z.number().int().positive()).optional(),
}).strict().refine(({ start, period, journal }) => !start || start <= period && (!journal || start === period));

function unavailable() { return new WorkflowError("This Finance workspace is unavailable or you do not have access.", 404); }
function row(domainId: string) {
  return db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools mt ON mt.domain_id = d.id
    AND mt.tool_id = 'finance-actuals' WHERE d.id = ?`).get(domainId) as { id: string; name: string } | undefined;
}
function scope(actor: Actor, domainId: string, manage = false) {
  const domain = row(domainId);
  if (!domain || !(manage ? canManageDomain(actor, domainId) : canReadDomain(actor, domainId))) throw unavailable();
  return domain;
}
function money(value: string) {
  const match = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new WorkflowError("Use amounts with up to two decimal places, without currency symbols or commas.");
  const cents = Number(match[2]) * 100 + Number((match[3] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new WorkflowError("An amount is too large.");
  return match[1] ? -cents : cents;
}
function code(value: string) {
  const parsed = codeSchema.safeParse(value);
  if (!parsed.success) throw new WorkflowError("Account and cost centre are required and must be under 80 characters.");
  return parsed.data;
}
function period(value: string) {
  const parsed = periodSchema.safeParse(value);
  if (!parsed.success) throw new WorkflowError("Use periods in YYYY-MM format.");
  return parsed.data;
}
function event(domainId: string, kind: string, id: string, action: string, actor: Actor, note = "") {
  db().prepare(`INSERT INTO finance_events (domain_id, entity_kind, entity_id, action, actor_id, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(domainId, kind, id, action, actor.id, note, new Date().toISOString());
}

export function financeDepartments(actor: Actor) {
  return (db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools mt ON mt.domain_id = d.id
    AND mt.tool_id = 'finance-actuals' ORDER BY d.name`).all() as { id: string; name: string }[])
    .filter((domain) => canReadDomain(actor, domain.id));
}

export function assignedFinanceVariances(actor: Actor) {
  const rows = db().prepare(`SELECT v.id, v.domain_id AS domainId, v.period, v.account, v.cost_center AS costCenter,
    v.created_at AS createdAt FROM finance_variances v JOIN module_tools t ON t.domain_id = v.domain_id AND t.tool_id = 'finance-actuals'
    WHERE v.status = 'open' AND v.assignee_id = ?`).all(actor.id) as {
      id: string; domainId: string; period: string; account: string; costCenter: string; createdAt: string;
    }[];
  return rows.filter(({ domainId }) => canReadDomain(actor, domainId));
}
const financeViews = { "finance-actuals": "actuals", "finance-planner": "budgets", "finance-forecast": "forecasts", "finance-spend-tool": "spend", "finance-close": "close", "finance-reports": "reports" } as const;
export function reportsInstalled(id: string) {
  return !!db().prepare("SELECT 1 FROM module_tools WHERE domain_id=? AND tool_id='finance-reports'").get(id);
}
export function financeToolCatalog(actor: Actor) {
  const current = accountById(actor.id);
  if (!current) return [];
  return financeDepartments(current).flatMap((domain) => financeToolIds
    .filter(id => id !== "finance-reports" || reportsInstalled(domain.id)).map((id) => {
    const tool = libraryToolManifest(id);
    return { id, name: tool.name, description: tool.description, domain, view: financeViews[id],
      objectName: Object.values(tool.objects).map(({ name }) => name).join(" · ") };
  }));
}
export function financeObjectCatalog(actor: Actor) {
  const objects = new Map(financeToolIds.flatMap((id) => Object.values(libraryToolManifest(id).objects).map((object) => [object.id, object] as const)));
  const views: Record<string, string> = { "finance-dashboard":"reports", "finance-ledger": "actuals", "finance-budgets": "budgets", "finance-spend": "spend", "finance-reviews": "close" };
  const current = accountById(actor.id);
  if (!current) return [];
  return financeDepartments(current).flatMap((domain) => financeObjects
    .filter(id=>id!=="finance-dashboard" || reportsInstalled(domain.id)).map((id) => {
    const object = objects.get(id)!;
    const dashboard = id==="finance-dashboard";
    const currentLayout = dashboard && db().prepare(`SELECT revision, json_extract(layout,'$.title') AS title
      FROM finance_dashboard_versions WHERE domain_id=? ORDER BY revision DESC LIMIT 1`).get(domain.id);
    const description = currentLayout ? `${currentLayout.title} · Layout v${currentLayout.revision} · Refresh from the ledger and approved budgets` : object.description;
    const href = `/finance/${domain.id}?view=${views[id]}` + (dashboard ? "&report=dashboard" : "");
    return { id, name:object.name, description, domain, view:views[id], href };
  }));
}
export function installFinance(actor: Actor, domainId: string) {
  if (!db().prepare("SELECT 1 FROM domains WHERE id = ?").get(domainId) || !canManageDomain(actor, domainId)) throw unavailable();
  return transaction(() => {
    const at = new Date().toISOString();
    for (const objectId of financeObjects) db().prepare(`INSERT OR IGNORE INTO module_objects
      (domain_id, object_id, added_by, added_at) VALUES (?, ?, ?, ?)`).run(domainId, objectId, actor.id, at);
    let changed = false;
    for (const toolId of financeTools) {
      const result = db().prepare(`INSERT OR IGNORE INTO module_tools
        (domain_id, tool_id, added_by, added_at) VALUES (?, ?, ?, ?)`).run(domainId, toolId, actor.id, at);
      changed ||= result.changes > 0;
    }
    if (changed) {
      event(domainId, "suite", domainId, "installed", actor);
      db().prepare(`INSERT INTO setup_events (template_id, domain_id, approved_by, created_at, manifest_version, manifest_digest)
        VALUES (?, ?, ?, ?, ?, ?)`).run(financeBundle.id, domainId, actor.id, at, financeBundle.version, financeBundle.digest);
    }
    return { changed };
  });
}

export function importLedger(actor: Actor, domainId: string, filename: string, text: string) {
  scope(actor, domainId, true);
  if (typeof filename !== "string" || !filename.toLowerCase().endsWith(".csv"))
    throw new WorkflowError("Choose a CSV file up to 2 MB.");
  return saveLedger(actor, domainId, filename, text, delimitedFinanceRows(text, ledgerHeaders));
}

export type FinanceJournalLine = {account:string; center:string; description:string; debit:number; credit:number};

export function postFinanceJournal(actor:Actor, domainId:string, journal:string, month:string, lines:FinanceJournalLine[]) {
  const current = accountById(actor.id);
  if (!current) throw unavailable();
  scope(current,domainId,true);
  if (!lines.length || lines.some(l=>![l.debit,l.credit].every(Number.isSafeInteger)))
    throw new WorkflowError("Review the journal amounts before posting.");
  const rows = lines.map(l=>[journal,month,l.account,l.center,l.description,(l.debit/100).toFixed(2),(l.credit/100).toFixed(2)]);
  return saveLedger(actor,domainId,journal,JSON.stringify(rows),rows,"posted");
}

function saveLedger(actor: Actor, domainId: string, filename: string, source: string | Buffer, rows: string[][], action="imported") {
  const entries = rows
    .map(([journal, p, account, center, description, debit, credit]) => {
      if (!journal || journal.length > 80 || description.length > 300) throw new WorkflowError("Each journal needs a reference and a short description.");
      const debitCents = money(debit || "0"), creditCents = money(credit || "0");
      if (debitCents < 0 || creditCents < 0 || (debitCents === 0 && creditCents === 0) || (debitCents && creditCents))
        throw new WorkflowError("Each ledger line needs one non-negative debit or credit.");
      return { journal, period: period(p), account: code(account), center: code(center), description, debitCents, creditCents };
    });
  const journals = new Map<string, bigint>();
  for (const item of entries) {
    const key = `${item.journal}:${item.period}`;
    journals.set(key, (journals.get(key) ?? 0n) + BigInt(item.debitCents) - BigInt(item.creditCents));
  }
  if ([...journals.values()].some((total) => total !== 0n)) throw new WorkflowError("Every journal must balance within its period.");
  const digest = createHash("sha256").update(source).digest("hex");
  return joinOrStartTransaction(() => {
    if (entries.some((item) => db().prepare("SELECT 1 FROM finance_closes WHERE domain_id = ? AND period = ?")
      .get(domainId, item.period))) throw new WorkflowError("A signed period cannot receive new ledger entries.", 409);
    if (entries.some((item) => db().prepare(`SELECT 1 FROM finance_ledger_entries
      WHERE domain_id = ? AND period = ? AND journal = ? LIMIT 1`).get(domainId, item.period, item.journal)))
      throw new WorkflowError("A journal reference in this file has already been imported for its period.", 409);
    if (db().prepare("SELECT 1 FROM finance_imports WHERE domain_id = ? AND digest = ?").get(domainId, digest))
      throw new WorkflowError("This ledger file has already been imported.", 409);
    const id = randomUUID(), at = new Date().toISOString();
    db().prepare(`INSERT INTO finance_imports VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(id, domainId, filename.slice(0, 150), digest, entries.length, actor.id, at);
    const insert = db().prepare(`INSERT INTO finance_ledger_entries
      (domain_id, import_id, journal, period, account, cost_center, description, debit_cents, credit_cents)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const item of entries) insert.run(domainId, id, item.journal, item.period, item.account, item.center,
      item.description, item.debitCents, item.creditCents);
    event(domainId, "import", id, action, actor, `${entries.length} journal lines`);
    return { id, count: entries.length };
  });
}

export function createFinanceVersion(actor: Actor, domainId: string, kind: "budget" | "forecast", label: string, text: string) {
  scope(actor, domainId);
  return saveFinanceVersion(actor, domainId, kind, label, delimitedFinanceRows(text, planHeaders));
}

function saveFinanceVersion(actor: Actor, domainId: string, kind: "budget" | "forecast", label: string, rows: string[][]) {
  if (kind !== "budget" && kind !== "forecast") throw new WorkflowError("Choose a budget or forecast version.");
  if (typeof label !== "string" || label.trim().length < 2 || label.length > 100)
    throw new WorkflowError("Enter a version name between 2 and 100 characters.");
  const lines = rows
    .map(([p, account, center, amount]) => ({ period: period(p), account: code(account), center: code(center), amount: money(amount) }));
  const keys = lines.map((item) => `${item.period}\0${item.account}\0${item.center}`);
  if (new Set(keys).size !== lines.length) throw new WorkflowError("A budget version cannot repeat the same period, account, and cost centre.");
  return transaction(() => {
    const base = kind === "forecast" ? latestApprovedPlan(domainId,"budget") : undefined;
    if (kind === "forecast" && !base) throw new WorkflowError("Approve a budget before creating a forecast.");
    const id = randomUUID(), at = new Date().toISOString();
    db().prepare(`INSERT INTO finance_versions
      (id, domain_id, kind, label, status, based_on, created_by, created_at) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?)`)
      .run(id, domainId, kind, label.trim(), base?.id ?? null, actor.id, at);
    const insert = db().prepare(`INSERT INTO finance_lines VALUES (?, ?, ?, ?, ?)`);
    for (const line of lines) insert.run(id, line.period, line.account, line.center, line.amount);
    event(domainId, "version", id, "created", actor, `${kind}: ${label.trim()}`);
    return { id, count: lines.length };
  });
}

export function requireFinanceUpload(actor: Actor, domainId: string, kind: FinanceUploadKind) {
  if (kind !== "ledger" && kind !== "budget" && kind !== "forecast")
    throw new WorkflowError("Choose a ledger, budget, or forecast upload.", 404);
  scope(actor, domainId, kind === "ledger");
}

export async function uploadFinanceFile(actor: Actor, domainId: string, kind: FinanceUploadKind, file: File, label: string) {
  requireFinanceUpload(actor, domainId, kind);
  const { filename, bytes, rows } = await readFinanceFile(file, kind);
  requireFinanceUpload(actor, domainId, kind);
  return kind === "ledger" ? saveLedger(actor, domainId, filename, bytes, rows)
    : saveFinanceVersion(actor, domainId, kind, label, rows);
}
export function submitFinanceVersion(actor: Actor, domainId: string, id: string) {
  scope(actor, domainId);
  transaction(() => {
    const version = db().prepare(`SELECT created_by AS createdBy FROM finance_versions
      WHERE id = ? AND domain_id = ? AND status = 'draft' AND submitted_at IS NULL`)
      .get(id, domainId) as { createdBy: string } | undefined;
    if (!version) throw new WorkflowError("This version is no longer awaiting submission.", 409);
    if (version.createdBy !== actor.id && !canManageDomain(actor, domainId)) throw unavailable();
    db().prepare(`UPDATE finance_versions SET submitted_by = ?, submitted_at = ? WHERE id = ?`)
      .run(actor.id, new Date().toISOString(), id);
    event(domainId, "version", id, "submitted", actor);
  });
}
export function approveFinanceVersion(actor: Actor, domainId: string, id: string) {
  scope(actor, domainId, true);
  return transaction(() => {
    const result = db().prepare(`UPDATE finance_versions SET status = 'approved', approved_by = ?, approved_at = ?
      WHERE id = ? AND domain_id = ? AND status = 'draft' AND submitted_at IS NOT NULL`)
      .run(actor.id, new Date().toISOString(), id, domainId);
    if (!result.changes) throw new WorkflowError("Submit a draft version before approval, or choose one still awaiting approval.", 409);
    event(domainId, "version", id, "approved", actor);
  });
}

const dimensionInput = z.object({ period: periodSchema, account: codeSchema, costCenter: codeSchema });
const varianceInput = dimensionInput.extend({ note: noteSchema });
const manualVarianceInput = varianceInput.extend({
  journal: z.union([codeSchema, z.literal("")]).optional(),
  confirmUnmatched: z.literal("yes").optional(),
});
const ledgerVarianceInput = varianceInput.extend({
  comparison: z.enum(ledgerComparisonKeys), fingerprint: z.string().regex(/^[a-f0-9]{64}$/), requestId: z.uuid(),
}).strict();
const varianceSourceSchema = z.object({
  comparison: z.enum(ledgerComparisonKeys), basisPeriod: periodSchema, planVersionId: z.string().nullable(),
  actual: z.number().int(), baseline: z.number().int(), variance: z.number().int(),
});

function parseVarianceSource(value: string | null): LedgerVarianceSource | null {
  if (value === null) return null;
  const source = varianceSourceSchema.safeParse(JSON.parse(value));
  return source.success ? source.data : null;
}

function assertOpenVariancePeriod(domainId: string, selectedPeriod: string) {
  if (db().prepare("SELECT 1 FROM finance_closes WHERE domain_id = ? AND period = ?").get(domainId, selectedPeriod))
    throw new WorkflowError("This period is signed off. Choose an open period.", 409);
}

function insertVariance(actor: Actor, domainId: string, id: string, data: z.infer<typeof varianceInput>, source?: LedgerVarianceSource, journal?: string) {
  db().prepare(`INSERT INTO finance_variances
    (id, domain_id, period, account, cost_center, note, status, created_by, created_at, assignee_id, source_snapshot, source_journal)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`)
    .run(id, domainId, data.period, data.account, data.costCenter, data.note, actor.id, new Date().toISOString(),
      actor.id, source ? JSON.stringify(source) : null, journal || null);
  event(domainId, "variance", id, "opened", actor, data.note);
  return id;
}

export function addVariance(actor: Actor, domainId: string, input: unknown) {
  scope(actor, domainId);
  const parsed = manualVarianceInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Enter a period, account, cost centre, and explanation.");
  return transaction(() => {
    const data = parsed.data;
    assertOpenVariancePeriod(domainId, data.period);
    if (data.journal && !db().prepare(`SELECT 1 FROM finance_ledger_entries
      WHERE domain_id = ? AND period = ? AND account = ? AND cost_center = ? AND journal = ?`)
      .get(domainId, data.period, data.account, data.costCenter, data.journal))
      throw new WorkflowError("Check the journal reference for this period, account and cost centre.");
    const comparison = financeLedgerEvidence(actor, domainId, { ...data, comparison: "budget" });
    const row = comparison.evidence[0];
    if (!row && !data.confirmUnmatched &&
        !financePlanLines(data.period, financeApprovedPlans(domainId, data.period).forecastId, data).length)
      throw new WorkflowError("Check the account and cost centre or confirm the unmatched combination.");
    const source = ledgerVarianceSource("budget", comparison, row);
    return insertVariance(actor, domainId, randomUUID(), data, source ?? undefined, data.journal);
  });
}

export function addLedgerVariance(actor: Actor, domainId: string, input: unknown) {
  requireFinanceLedgerAccess(actor, domainId);
  const parsed = ledgerVarianceInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Review the ledger evidence and enter an investigation note.");
  const data = parsed.data;
  return transaction(() => {
    const existing = db().prepare(`SELECT period, account, cost_center AS costCenter, note, source_snapshot AS source
      FROM finance_variances WHERE id = ? AND domain_id = ? AND created_by = ?`).get(data.requestId, domainId, actor.id) as
      { period: string; account: string; costCenter: string; note: string; source: string | null } | undefined;
    if (existing) {
      const source = parseVarianceSource(existing.source);
      if (source && existing.period === data.period && existing.account === data.account && existing.costCenter === data.costCenter &&
        existing.note === data.note && source.comparison === data.comparison &&
        ledgerVarianceFingerprint(domainId, existing, source) === data.fingerprint) return data.requestId;
      throw new WorkflowError("This review was already saved. Open Month-end review to see it.", 409);
    }
    assertOpenVariancePeriod(domainId, data.period);
    const comparison = financeLedgerEvidence(actor, domainId, data);
    const source = ledgerVarianceSource(data.comparison, comparison, comparison.evidence[0]);
    if (!comparison.hasPeriodPostings || !source || ledgerVarianceFingerprint(domainId, data, source) !== data.fingerprint)
      throw new WorkflowError("The ledger comparison changed. Run Ask Finance again and review the updated figures before saving.", 409);
    return insertVariance(actor, domainId, data.requestId, data, source);
  });
}
export function assignVariance(actor: Actor, domainId: string, id: string, assigneeId: string) {
  scope(actor, domainId, true);
  if (!db().prepare("SELECT 1 FROM domain_memberships WHERE domain_id = ? AND user_id = ?").get(domainId, assigneeId) &&
    !db().prepare("SELECT 1 FROM users WHERE id = ? AND role = 'function_owner'").get(assigneeId))
    throw new WorkflowError("Choose a member of this department.");
  transaction(() => {
    const result = db().prepare(`UPDATE finance_variances SET assignee_id = ?
      WHERE id = ? AND domain_id = ? AND status = 'open'`).run(assigneeId, id, domainId);
    if (!result.changes) throw new WorkflowError("This variance is no longer open.", 409);
    event(domainId, "variance", id, "assigned", actor, assigneeId);
  });
}
export function resolveVariance(actor: Actor, domainId: string, id: string, evidence: string) {
  scope(actor, domainId);
  if (!noteSchema.safeParse(evidence).success) throw new WorkflowError("Record the evidence used to resolve this variance.");
  transaction(() => {
    const result = db().prepare(`UPDATE finance_variances SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution_note = ?
      WHERE id = ? AND domain_id = ? AND status = 'open' AND (assignee_id = ? OR ? = 1)`)
      .run(actor.id, new Date().toISOString(), evidence.trim(), id, domainId, actor.id, Number(canManageDomain(actor, domainId)));
    if (!result.changes) throw new WorkflowError("This variance is no longer open or assigned to you.", 409);
    event(domainId, "variance", id, "resolved", actor, evidence.trim());
  });
}
export const spendInput = dimensionInput.extend({ title: z.string().trim().min(2).max(120), amount: z.string().trim().max(16), reason: noteSchema });

export function validateSpendRequest(actor: Actor, domainId: string, input: unknown) {
  scope(actor, domainId);
  const parsed = spendInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Complete the spend request, including its amount and reason.");
  const amount = money(parsed.data.amount);
  if (amount <= 0) throw new WorkflowError("Spend amount must be greater than zero.");
  if (db().prepare("SELECT 1 FROM finance_closes WHERE domain_id = ? AND period = ?").get(domainId, parsed.data.period))
    throw new WorkflowError("This period is signed off. Choose an open period.", 409);
  return { data: parsed.data, amount };
}

export function requestSpend(actor: Actor, domainId: string, input: unknown) {
  const id = randomUUID(), at = new Date().toISOString();
  joinOrStartTransaction(() => {
    const { data, amount } = validateSpendRequest(actor, domainId, input);
    db().prepare(`INSERT INTO finance_spend
      (id, domain_id, title, period, account, cost_center, amount_cents, reason, status, requested_by, requested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
      .run(id, domainId, data.title, data.period, data.account, data.costCenter, amount, data.reason, actor.id, at);
    event(domainId, "spend", id, "requested", actor, data.reason);
  });
  return id;
}
function availableForSpend(domainId: string, p: string, account: string, center: string) {
  const version = latestApprovedPlan(domainId,"budget");
  if (!version) return null;
  const line = db().prepare(`SELECT amount_cents AS amount FROM finance_lines
    WHERE version_id = ? AND period = ? AND account = ? AND cost_center = ?`)
    .get(version.id, p, account, center) as { amount: number } | undefined;
  if (!line) return null;
  const actual = db().prepare(`SELECT COALESCE(SUM(debit_cents - credit_cents), 0) AS amount
    FROM finance_ledger_entries WHERE domain_id = ? AND period = ? AND account = ? AND cost_center = ?`)
    .get(domainId, p, account, center) as { amount: number };
  const committed = db().prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS amount FROM finance_spend
    WHERE domain_id = ? AND period = ? AND account = ? AND cost_center = ? AND status = 'approved'
    AND posted_journal IS NULL`)
    .get(domainId, p, account, center) as { amount: number };
  return line.amount - actual.amount - committed.amount;
}
export function decideSpend(actor: Actor, domainId: string, id: string, decision: "approved" | "declined", note: string) {
  scope(actor, domainId, true);
  if (decision !== "approved" && decision !== "declined") throw new WorkflowError("Choose an approval decision.");
  if (!noteSchema.safeParse(note).success) throw new WorkflowError("Record a reason for the decision.");
  transaction(() => {
    const request = db().prepare(`SELECT period, account, cost_center AS costCenter, amount_cents AS amount
      FROM finance_spend WHERE id = ? AND domain_id = ? AND status = 'pending'`).get(id, domainId) as
      { period: string; account: string; costCenter: string; amount: number } | undefined;
    if (!request) throw new WorkflowError("This request is no longer awaiting a decision.", 409);
    if (decision === "approved") {
      const available = availableForSpend(domainId, request.period, request.account, request.costCenter);
      if (available === null) throw new WorkflowError("Approve a budget line for this period, account, and cost centre first.");
      if (request.amount > available) throw new WorkflowError("This request exceeds the remaining budget. Revise the budget or decline the request.");
    }
    const result = db().prepare(`UPDATE finance_spend SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?
      WHERE id = ? AND domain_id = ? AND status = 'pending'`)
      .run(decision, actor.id, new Date().toISOString(), note.trim(), id, domainId);
    if (!result.changes) throw new WorkflowError("This request is no longer awaiting a decision.", 409);
    event(domainId, "spend", id, decision, actor, note.trim());
  });
}
export function reconcileSpend(actor: Actor, domainId: string, id: string, journal: string) {
  scope(actor, domainId, true);
  if (!journal.trim() || journal.length > 80) throw new WorkflowError("Enter the matching ledger journal reference.");
  transaction(() => {
    const request = db().prepare(`SELECT period, account, cost_center AS costCenter, amount_cents AS amount
      FROM finance_spend WHERE id = ? AND domain_id = ? AND status = 'approved' AND posted_journal IS NULL`)
      .get(id, domainId) as { period: string; account: string; costCenter: string; amount: number } | undefined;
    if (!request) throw new WorkflowError("This request is no longer awaiting ledger matching.", 409);
    if (db().prepare("SELECT 1 FROM finance_spend WHERE domain_id = ? AND posted_journal = ?").get(domainId, journal.trim()))
      throw new WorkflowError("This journal is already matched to another spend request.", 409);
    const match = db().prepare(`SELECT COALESCE(SUM(debit_cents - credit_cents), 0) AS amount
      FROM finance_ledger_entries WHERE domain_id = ? AND period = ? AND account = ? AND cost_center = ? AND journal = ?`)
      .get(domainId, request.period, request.account, request.costCenter, journal.trim()) as { amount: number };
    if (match.amount !== request.amount) throw new WorkflowError("The journal must match this request's period, account, cost centre, and exact amount.");
    db().prepare(`UPDATE finance_spend SET posted_journal = ?, posted_by = ?, posted_at = ? WHERE id = ?`)
      .run(journal.trim(), actor.id, new Date().toISOString(), id);
    event(domainId, "spend", id, "matched to ledger", actor, journal.trim());
  });
}
function outstandingReviews(domainId: string, month: string) {
  // Count the whole month, including records beyond the visible lists.
  return db().prepare(`SELECT
    (SELECT COUNT(*) FROM finance_variances WHERE domain_id = ? AND period = ? AND status = 'open') AS open,
    COUNT(*) FILTER (WHERE status = 'pending') AS pending,
    COUNT(*) FILTER (WHERE status = 'approved' AND posted_journal IS NULL) AS unmatched
    FROM finance_spend WHERE domain_id = ? AND period = ?`).get(domainId, month, domainId, month) as
    { open: number; pending: number; unmatched: number };
}

export function signClose(actor: Actor, domainId: string, p: string, note: string) {
  scope(actor, domainId, true);
  const selected = period(p);
  if (!noteSchema.safeParse(note).success) throw new WorkflowError("Add a short month-end sign-off note.");
  return transaction(() => {
    if (!db().prepare("SELECT 1 FROM finance_ledger_entries WHERE domain_id = ? AND period = ? LIMIT 1").get(domainId, selected))
      throw new WorkflowError("Import ledger entries for this period before signing off.");
    if (db().prepare("SELECT 1 FROM finance_closes WHERE domain_id = ? AND period = ?").get(domainId, selected))
      throw new WorkflowError("This period is already signed off.", 409);
    const { budgetId, forecastId } = financeApprovedPlans(domainId, selected);
    if (!budgetId) throw new WorkflowError("Approve a budget before signing off.");
    if (!db().prepare("SELECT 1 FROM finance_lines WHERE version_id = ? AND period = ?").get(budgetId, selected))
      throw new WorkflowError("The approved budget has no lines for this period.");
    const { open, pending, unmatched } = outstandingReviews(domainId, selected);
    if (open) throw new WorkflowError("Resolve open variances for this period before signing off.");
    if (pending) throw new WorkflowError("Decide pending spend requests for this period before signing off.");
    if (unmatched) throw new WorkflowError("Match approved spend requests to ledger journals before signing off.");
    const id = randomUUID();
    db().prepare(`INSERT INTO finance_closes
      (id, domain_id, period, note, signed_by, signed_at, budget_version_id, forecast_version_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, domainId, selected, note.trim(), actor.id, new Date().toISOString(), budgetId, forecastId ?? null);
    event(domainId, "close", id, "signed", actor, note.trim());
    return id;
  });
}

type FinanceDimension = { account: string; costCenter: string };
type FinanceScopeFilter = Omit<LedgerScope, "period">;

function financeDimensions(filter: FinanceScopeFilter) {
  const conditions: string[] = [];
  const values: string[] = [];
  if (filter.account) { conditions.push("account = ?"); values.push(code(filter.account)); }
  if (filter.costCenter) { conditions.push("cost_center = ?"); values.push(code(filter.costCenter)); }
  return { condition: conditions.length ? `AND ${conditions.join(" AND ")}` : "", values };
}

function financeActuals(domainId: string, selectedPeriod: string, filter: FinanceScopeFilter = {}) {
  const { condition, values } = financeDimensions(filter);
  return db().prepare(`SELECT account, cost_center AS costCenter, SUM(debit_cents - credit_cents) AS actual
    FROM finance_ledger_entries WHERE domain_id = ? AND period = ? ${condition}
    GROUP BY account, cost_center`).all(domainId, selectedPeriod, ...values) as (FinanceDimension & { actual: number })[];
}

function financePlanLines(selectedPeriod: string, versionId?: string, filter: FinanceScopeFilter = {}) {
  if (!versionId) return [];
  const { condition, values } = financeDimensions(filter);
  return db().prepare(`SELECT account, cost_center AS costCenter, amount_cents AS amount
    FROM finance_lines WHERE version_id = ? AND period = ? ${condition}`).all(versionId, selectedPeriod, ...values) as
    (FinanceDimension & { amount: number })[];
}

function latestApprovedPlan(domainId: string, kind: "budget" | "forecast") {
  // Approvals can share a millisecond. The audit sequence records their actual order.
  return db().prepare(`SELECT v.id FROM finance_versions v
    LEFT JOIN finance_events e ON e.domain_id = v.domain_id AND e.entity_id = v.id
      AND e.entity_kind = 'version' AND e.action = 'approved'
    WHERE v.domain_id = ? AND v.kind = ? AND v.status = 'approved'
    ORDER BY v.approved_at DESC, e.id DESC, v.rowid DESC LIMIT 1`)
    .get(domainId,kind) as { id:string } | undefined;
}

function financeApprovedPlans(domainId: string, selectedPeriod: string) {
  const close = db().prepare(`SELECT budget_version_id AS budgetId, forecast_version_id AS forecastId
    FROM finance_closes WHERE domain_id = ? AND period = ?`).get(domainId, selectedPeriod) as
    { budgetId: string | null; forecastId: string | null } | undefined;
  if (close) return { signed:true, budgetId: close.budgetId ?? undefined, forecastId: close.forecastId ?? undefined };
  return { signed:false, budgetId: latestApprovedPlan(domainId,"budget")?.id, forecastId: latestApprovedPlan(domainId,"forecast")?.id };
}

function priorFinancePeriod(value: string) {
  const [year, month] = value.split("-").map(Number);
  if (month > 1) return `${String(year).padStart(4, "0")}-${String(month - 1).padStart(2, "0")}`;
  return year > 0 ? `${String(year - 1).padStart(4, "0")}-12` : null;
}

// Use the same plan selection as Budget vs actuals, including the original budget at close.
export function dashboardMonths(actor: Actor, domainId: string, through: string, center: string) {
  const current = accountById(actor.id);
  if (!current || !reportsInstalled(domainId)) throw unavailable();
  scope(current, domainId);
  const filter = center ? {costCenter:code(center)} : {};
  const months = [];
  let selected: string | null = period(through);
  for (let i=0; selected && i<6; i++) {
    const {budgetId, signed} = financeApprovedPlans(domainId,selected);
    const actuals = financeActuals(domainId,selected,filter);
    const budgets = financePlanLines(selected,budgetId,filter);
    const posted = actuals.length>0 || !!(center && db().prepare(
      "SELECT 1 FROM finance_ledger_entries WHERE domain_id=? AND period=? LIMIT 1").get(domainId,selected));
    months.unshift({period:selected,signed,actuals,budgets,posted});
    selected = priorFinancePeriod(selected);
  }
  return months;
}

export function requireFinanceLedgerAccess(actor: Actor, domainId: string) {
  scope(actor, domainId);
}

export function financeLedgerEvidence(actor: Actor, domainId: string, selection: LedgerAnalysisScope) {
  requireFinanceLedgerAccess(actor, domainId);
  const chosenPeriod = period(selection.period);
  const current = financeActuals(domainId, chosenPeriod, selection);
  const prior = selection.comparison === "previous" ? priorFinancePeriod(chosenPeriod) : null;
  const plans = selection.comparison !== "previous" ? financeApprovedPlans(domainId, chosenPeriod) : null;
  const basisVersionId = selection.comparison === "budget" ? plans?.budgetId : plans?.forecastId;
  const baseline = selection.comparison === "previous" ? (prior ? financeActuals(domainId, prior, selection)
    .map(({ actual, ...dimension }) => ({ ...dimension, amount: actual })) : []) :
    financePlanLines(chosenPeriod, basisVersionId, selection);
  const key = ({ account, costCenter }: FinanceDimension) => JSON.stringify([account, costCenter]);
  const currentByKey = new Map(current.map((item) => [key(item), item.actual]));
  const baselineByKey = new Map(baseline.map((item) => [key(item), item.amount]));
  const buckets = new Map([...current, ...baseline].map((item) => [key(item), item]));
  const rows = [...buckets].map(([dimension, { account, costCenter }]) => {
    const actual = currentByKey.get(dimension) ?? 0;
    const comparison = baselineByKey.get(dimension) ?? null;
    const variance = comparison === null ? null : actual - comparison;
    if (![actual, comparison ?? 0, variance ?? 0].every(Number.isSafeInteger))
      throw new WorkflowError("This scope has totals outside the range for ledger analysis. Choose a narrower scope.", 422);
    return { account, costCenter, actual, comparison, variance };
  }).sort((a, b) => Math.abs(b.variance ?? b.actual) - Math.abs(a.variance ?? a.actual) ||
    a.account.localeCompare(b.account) || a.costCenter.localeCompare(b.costCenter));
  const evidence: LedgerEvidence[] = rows.slice(0, 20).map((item, index) => ({ reference: `L${index + 1}`, ...item }));
  const hasPeriodPostings = current.length > 0 || Boolean(db().prepare(
    "SELECT 1 FROM finance_ledger_entries WHERE domain_id = ? AND period = ? LIMIT 1").get(domainId, chosenPeriod));
  return { evidence, basisPeriod: selection.comparison === "previous" ? prior : chosenPeriod, scopeCount: rows.length,
    basisVersionId: basisVersionId ?? null, hasPeriodPostings, evaluatedMissingComparison: evidence.some(({ comparison }) => comparison === null) };
}

export function ledgerVarianceSource(comparison: LedgerAnalysisScope["comparison"],
  basis: { basisPeriod: string | null; basisVersionId: string | null }, row?: LedgerEvidence): LedgerVarianceSource | null {
  if (!basis.basisPeriod || !row || row.comparison === null || !row.variance) return null;
  return { comparison, basisPeriod: basis.basisPeriod, planVersionId: basis.basisVersionId,
    actual: row.actual, baseline: row.comparison, variance: row.variance };
}

export function ledgerVarianceFingerprint(domainId: string, dimensions: LedgerScope, source: LedgerVarianceSource) {
  return createHash("sha256").update(JSON.stringify([domainId, dimensions.period, dimensions.account, dimensions.costCenter,
    source.comparison, source.basisPeriod, source.planVersionId, source.actual, source.baseline, source.variance])).digest("hex");
}

export function financeLedgerPostings(actor: Actor, domainId: string, selection: LedgerPostingScope & { after?: number }): LedgerPostings {
  requireFinanceLedgerAccess(actor, domainId);
  const chosenPeriod = period(selection.period);
  const start = selection.start === undefined ? chosenPeriod : period(selection.start);
  if (start > chosenPeriod || (selection.journal && start !== chosenPeriod)) throw new WorkflowError("Choose a valid ledger period or a single journal month.");
  const { condition, values } = financeDimensions(selection);
  const journalFilter = selection.journal ? "AND journal = ?" : "";
  if (selection.journal) values.push(code(selection.journal));
  const pageSize = 25;
  const rows = db().prepare(`SELECT id, period, journal, account, cost_center AS costCenter, description,
    debit_cents AS debit, credit_cents AS credit FROM finance_ledger_entries
    WHERE domain_id = ? AND period BETWEEN ? AND ? AND id > ? ${condition} ${journalFilter} ORDER BY id LIMIT ?`)
    .all(domainId, start, chosenPeriod, selection.after ?? 0, ...values, pageSize + 1) as LedgerPosting[];
  return { rows: rows.slice(0, pageSize).map((row) => ({ ...row })), next: rows.length > pageSize ? rows[pageSize - 1].id : null };
}

export function financeDetail(actor: Actor, domainId: string, selectedPeriod?: string, selectedVersionId?: string, selectedVarianceId?: string) {
  const domain = scope(actor, domainId);
  const canManage = canManageDomain(actor, domainId);
  const imports = db().prepare(`SELECT i.id, i.filename, i.row_count AS rowCount, i.imported_at AS importedAt, u.name AS importedBy
    FROM finance_imports i JOIN users u ON u.id = i.imported_by WHERE i.domain_id = ? ORDER BY i.imported_at DESC LIMIT 20`)
    .all(domainId) as { id: string; filename: string; rowCount: number; importedAt: string; importedBy: string }[];
  const versions = db().prepare(`SELECT v.id, v.kind, v.label, v.status, v.based_on AS basedOn,
    v.created_by AS createdById, v.created_at AS createdAt, v.submitted_at AS submittedAt,
    v.approved_at AS approvedAt, u.name AS createdBy,
    (SELECT COUNT(*) FROM finance_lines l WHERE l.version_id = v.id) AS lineCount
    FROM finance_versions v JOIN users u ON u.id = v.created_by WHERE v.domain_id = ? ORDER BY v.created_at DESC`)
    .all(domainId) as { id: string; kind: string; label: string; status: string; basedOn: string | null;
      createdById: string; createdAt: string; submittedAt: string | null;
      approvedAt: string | null; createdBy: string; lineCount: number }[];
  const latest = db().prepare("SELECT MAX(period) AS period FROM finance_ledger_entries WHERE domain_id = ?")
    .get(domainId) as { period: string | null };
  const chosenPeriod = selectedPeriod && periodSchema.safeParse(selectedPeriod).success ? selectedPeriod : latest.period || new Date().toISOString().slice(0, 7);
  const closes = db().prepare(`SELECT c.id, c.period, c.note, c.signed_at AS signedAt, u.name AS signedBy,
    c.budget_version_id AS budgetVersionId, c.forecast_version_id AS forecastVersionId
    FROM finance_closes c JOIN users u ON u.id = c.signed_by WHERE c.domain_id = ? ORDER BY c.period DESC`)
    .all(domainId) as { id: string; period: string; note: string; signedAt: string; signedBy: string;
      budgetVersionId: string | null; forecastVersionId: string | null }[];
  const { budgetId, forecastId } = financeApprovedPlans(domainId, chosenPeriod);
  const actuals = financeActuals(domainId, chosenPeriod);
  const lines = (id?: string) => financePlanLines(chosenPeriod, id);
  const budgets = lines(budgetId), forecasts = lines(forecastId);
  const selectedVersion = selectedVersionId ? versions.find((item) => item.id === selectedVersionId) : undefined;
  const selectedLines = lines(selectedVersion?.id);
  const comparisonBase = selectedVersion?.kind === "budget" ? budgets : forecasts;
  const planKeys = new Set([...selectedLines, ...comparisonBase].map((item) => `${item.account}\0${item.costCenter}`));
  const planComparison = selectedVersion ? [...planKeys].map((key) => {
    const [account, costCenter] = key.split("\0");
    const proposed = selectedLines.find((item) => item.account === account && item.costCenter === costCenter)?.amount || 0;
    const approved = comparisonBase.find((item) => item.account === account && item.costCenter === costCenter)?.amount || 0;
    return { account, costCenter, proposed, approved, difference: proposed - approved };
  }).sort((a, b) => a.account.localeCompare(b.account) || a.costCenter.localeCompare(b.costCenter)) : [];
  const keys = new Set([...actuals, ...budgets, ...forecasts].map((item) => `${item.account}\0${item.costCenter}`));
  const comparison = [...keys].map((key) => {
    const [account, costCenter] = key.split("\0");
    const actual = actuals.find((item) => item.account === account && item.costCenter === costCenter)?.actual || 0;
    const budget = budgets.find((item) => item.account === account && item.costCenter === costCenter)?.amount ?? null;
    const forecast = forecasts.find((item) => item.account === account && item.costCenter === costCenter)?.amount ?? null;
    return { account, costCenter, actual, budget, forecast, variance: budget === null ? null : actual - budget };
  }).sort((a, b) => a.account.localeCompare(b.account) || a.costCenter.localeCompare(b.costCenter));
  const variances = (db().prepare(`SELECT v.id, v.period, v.account, v.cost_center AS costCenter, v.note, v.status,
    v.assignee_id AS assigneeId, a.name AS assigneeName, v.resolution_note AS resolutionNote,
    v.created_at AS createdAt, u.name AS createdBy, v.source_snapshot AS source, v.source_journal AS journal FROM finance_variances v
    JOIN users u ON u.id = v.created_by LEFT JOIN users a ON a.id = v.assignee_id
    WHERE v.domain_id = ? AND v.period = ? ORDER BY (v.id = ?) DESC, (v.status = 'open') DESC, v.created_at DESC LIMIT 100`)
    .all(domainId, chosenPeriod, selectedVarianceId?.slice(0, 80) ?? "") as { id: string; period: string; account: string; costCenter: string; note: string; status: string;
      assigneeId: string | null; assigneeName: string | null; resolutionNote: string | null; createdAt: string; createdBy: string;
      source: string | null; journal: string | null }[]).map(({ source, ...variance }) => ({ ...variance, source: parseVarianceSource(source) }));
  const members = canManage ? db().prepare(`SELECT m.user_id AS id, u.name FROM domain_memberships m
    JOIN users u ON u.id = m.user_id WHERE m.domain_id = ? ORDER BY u.name`).all(domainId) as
    { id: string; name: string }[] : [];
  const spends = db().prepare(`SELECT s.id, s.title, s.period, s.account, s.cost_center AS costCenter, s.amount_cents AS amount,
    s.reason, s.status, s.decision_note AS decisionNote, s.posted_journal AS postedJournal,
    s.requested_at AS requestedAt, u.name AS requestedBy
    FROM finance_spend s JOIN users u ON u.id = s.requested_by WHERE s.domain_id = ? AND s.period = ?
    ORDER BY (s.status = 'pending' OR (s.status = 'approved' AND s.posted_journal IS NULL)) DESC,
      s.requested_at DESC LIMIT 100`)
    .all(domainId, chosenPeriod) as { id: string; title: string; period: string; account: string; costCenter: string; amount: number;
      reason: string; status: string; decisionNote: string | null; postedJournal: string | null;
      requestedAt: string; requestedBy: string }[];
  const spendsWithAvailability = spends.map((item) => ({ ...item, available: item.status === "pending" ?
    availableForSpend(domainId, item.period, item.account, item.costCenter) : null }));
  const events = db().prepare(`SELECT e.action, e.entity_kind AS entityKind, e.note, e.created_at AS createdAt,
    u.name AS actorName FROM finance_events e JOIN users u ON u.id = e.actor_id
    WHERE e.domain_id = ? ORDER BY e.id DESC LIMIT 25`).all(domainId) as
    { action: string; entityKind: string; note: string; createdAt: string; actorName: string }[];
  const payrollCurrency = db().prepare("SELECT currency FROM payroll_account_maps WHERE finance_id=? LIMIT 1")
    .get(domainId)?.currency as string | undefined;
  return { domain, actorId: actor.id, canManage, reportsInstalled: reportsInstalled(domainId), payrollCurrency, imports, versions, period: chosenPeriod, comparison,
    selectedVersion, planComparison, variances, members, spends: spendsWithAvailability, closes, events, budgetId, forecastId,
    outstanding: canManage ? outstandingReviews(domainId, chosenPeriod) : null,
    hasActualLines: actuals.length > 0,
    hasBudgetLines: budgets.length > 0, hasForecastLines: forecasts.length > 0, hasSelectedLines: selectedLines.length > 0 };
}
