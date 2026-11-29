import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { canManageDomain, WorkflowError } from "./workflow";

const financeTools = ["finance-actuals", "finance-planner", "finance-forecast", "finance-spend-tool", "finance-close"] as const;
const financeObjects = ["finance-ledger", "finance-budgets", "finance-spend", "finance-reviews"] as const;
const periodSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const codeSchema = z.string().trim().min(1).max(80);
const noteSchema = z.string().trim().min(4).max(2000);
const fileSchema = z.string().min(1).max(2_000_000);

function unavailable() { return new WorkflowError("This Finance workspace is unavailable or you do not have access.", 404); }
function row(domainId: string) {
  return db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools mt ON mt.domain_id = d.id
    AND mt.tool_id = 'finance-actuals' WHERE d.id = ?`).get(domainId) as { id: string; name: string } | undefined;
}
function member(actor: Actor, domainId: string) {
  return actor.role === "function_owner" || Boolean(db().prepare(
    "SELECT 1 FROM domain_memberships WHERE domain_id = ? AND user_id = ?").get(domainId, actor.id));
}
function scope(actor: Actor, domainId: string, manage = false) {
  const domain = row(domainId);
  if (!domain || !(manage ? canManageDomain(actor, domainId) : member(actor, domainId))) throw unavailable();
  return domain;
}
function money(value: string) {
  const match = /^(-?)(\d{1,12})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new WorkflowError("Use amounts with up to two decimal places, without currency symbols or commas.");
  const cents = Number(match[2]) * 100 + Number((match[3] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new WorkflowError("An amount is too large.");
  return match[1] ? -cents : cents;
}
function csv(text: string, headers: string[]) {
  const records: string[][] = [];
  let field = "", record: string[] = [], quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') {
      if (field) throw new WorkflowError("The CSV contains an invalid quote.");
      quoted = true;
    } else if (char === ",") { record.push(field); field = ""; }
    else if (char === "\n") { record.push(field); if (record.some((item) => item.trim())) records.push(record); record = []; field = ""; }
    else if (char !== "\r") field += char;
  }
  if (quoted) throw new WorkflowError("The CSV has an unfinished quoted value.");
  record.push(field); if (record.some((item) => item.trim())) records.push(record);
  if (records.length < 2 || records.length > 5001) throw new WorkflowError("Use a CSV with a header and 1 to 5,000 data rows.");
  const actual = records.shift()!.map((item) => item.trim().toLowerCase().replace(/^\ufeff/, ""));
  if (actual.length !== headers.length || actual.some((item, i) => item !== headers[i]))
    throw new WorkflowError(`Expected CSV columns: ${headers.join(", ")}.`);
  if (records.some((item) => item.length !== headers.length)) throw new WorkflowError("Every CSV row must have the same number of columns.");
  return records.map((record) => record.map((item) => item.trim()));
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
    .filter((domain) => member(actor, domain.id));
}
export function financeToolCatalog(actor: Actor) {
  return financeDepartments(actor).flatMap((domain) => [
    { id: "finance-actuals", name: "Budget vs actuals", description: "Explore ledger actuals and budget variances", domain, view: "actuals", objectName: "General ledger · Budgets and forecasts" },
    { id: "finance-planner", name: "Budget planner", description: "Create and approve budget versions", domain, view: "budgets", objectName: "Budgets and forecasts" },
    { id: "finance-forecast", name: "Reforecast", description: "Create and approve forecast versions", domain, view: "forecasts", objectName: "Budgets and forecasts" },
    { id: "finance-spend-tool", name: "Spend requests", description: "Request and review planned spend", domain, view: "spend", objectName: "Spend requests · Budgets and forecasts" },
    { id: "finance-close", name: "Month-end review", description: "Resolve variances and sign off a period", domain, view: "close", objectName: "General ledger · Variance and close records" },
  ]);
}
export function financeObjectCatalog(actor: Actor) {
  return financeDepartments(actor).flatMap((domain) => [
    { id: "finance-ledger", name: "General ledger", description: "Imported, balanced journal lines", domain, view: "actuals" },
    { id: "finance-budgets", name: "Budgets and forecasts", description: "Versioned financial plans", domain, view: "budgets" },
    { id: "finance-spend", name: "Spend requests", description: "Requests and approval decisions", domain, view: "spend" },
    { id: "finance-reviews", name: "Variance and close records", description: "Explanations and month-end sign-offs", domain, view: "close" },
  ]);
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
    if (changed) event(domainId, "suite", domainId, "installed", actor);
    return { changed };
  });
}

export function importLedger(actor: Actor, domainId: string, filename: string, text: string) {
  scope(actor, domainId, true);
  if (!fileSchema.safeParse(text).success || !filename.toLowerCase().endsWith(".csv"))
    throw new WorkflowError("Choose a CSV file under 2 MB.");
  const entries = csv(text, ["journal", "period", "account", "cost_center", "description", "debit", "credit"])
    .map(([journal, p, account, center, description, debit, credit]) => {
      if (!journal || journal.length > 80 || description.length > 300) throw new WorkflowError("Each journal needs a reference and a short description.");
      const debitCents = money(debit || "0"), creditCents = money(credit || "0");
      if (debitCents < 0 || creditCents < 0 || (debitCents === 0 && creditCents === 0) || (debitCents && creditCents))
        throw new WorkflowError("Each ledger line needs one non-negative debit or credit.");
      return { journal, period: period(p), account: code(account), center: code(center), description, debitCents, creditCents };
    });
  const journals = new Map<string, number>();
  for (const item of entries) {
    const key = `${item.journal}:${item.period}`;
    journals.set(key, (journals.get(key) || 0) + item.debitCents - item.creditCents);
  }
  if ([...journals.values()].some((total) => total !== 0)) throw new WorkflowError("Every journal must balance within its period.");
  const digest = createHash("sha256").update(text).digest("hex");
  return transaction(() => {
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
    event(domainId, "import", id, "imported", actor, `${entries.length} journal lines`);
    return { id, count: entries.length };
  });
}

export function createFinanceVersion(actor: Actor, domainId: string, kind: "budget" | "forecast", label: string, text: string) {
  scope(actor, domainId);
  if (kind !== "budget" && kind !== "forecast") throw new WorkflowError("Choose a budget or forecast version.");
  if (!fileSchema.safeParse(text).success || label.trim().length < 2 || label.length > 100)
    throw new WorkflowError("Enter a version name and choose a CSV file under 2 MB.");
  const lines = csv(text, ["period", "account", "cost_center", "amount"])
    .map(([p, account, center, amount]) => ({ period: period(p), account: code(account), center: code(center), amount: money(amount) }));
  const keys = lines.map((item) => `${item.period}\0${item.account}\0${item.center}`);
  if (new Set(keys).size !== lines.length) throw new WorkflowError("A budget version cannot repeat the same period, account, and cost centre.");
  return transaction(() => {
    const base = kind === "forecast" ? db().prepare(`SELECT id FROM finance_versions WHERE domain_id = ?
      AND kind = 'budget' AND status = 'approved' ORDER BY approved_at DESC, id DESC LIMIT 1`)
      .get(domainId) as { id: string } | undefined : undefined;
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
export function addVariance(actor: Actor, domainId: string, input: unknown) {
  scope(actor, domainId);
  const parsed = dimensionInput.extend({ note: noteSchema }).safeParse(input);
  if (!parsed.success) throw new WorkflowError("Enter a period, account, cost centre, and explanation.");
  const id = randomUUID(), at = new Date().toISOString(), data = parsed.data;
  transaction(() => {
    if (db().prepare("SELECT 1 FROM finance_closes WHERE domain_id = ? AND period = ?").get(domainId, data.period))
      throw new WorkflowError("This period is signed off. Choose an open period.", 409);
    db().prepare(`INSERT INTO finance_variances
      (id, domain_id, period, account, cost_center, note, status, created_by, created_at, assignee_id)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`)
      .run(id, domainId, data.period, data.account, data.costCenter, data.note, actor.id, at, actor.id);
    event(domainId, "variance", id, "opened", actor, data.note);
  });
  return id;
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
export function requestSpend(actor: Actor, domainId: string, input: unknown) {
  scope(actor, domainId);
  const parsed = dimensionInput.extend({ title: z.string().trim().min(2).max(120), amount: z.string(), reason: noteSchema }).safeParse(input);
  if (!parsed.success) throw new WorkflowError("Complete the spend request, including its amount and reason.");
  const amount = money(parsed.data.amount);
  if (amount <= 0) throw new WorkflowError("Spend amount must be greater than zero.");
  const id = randomUUID(), at = new Date().toISOString(), data = parsed.data;
  transaction(() => {
    if (db().prepare("SELECT 1 FROM finance_closes WHERE domain_id = ? AND period = ?").get(domainId, data.period))
      throw new WorkflowError("This period is signed off. Choose an open period.", 409);
    db().prepare(`INSERT INTO finance_spend
      (id, domain_id, title, period, account, cost_center, amount_cents, reason, status, requested_by, requested_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
      .run(id, domainId, data.title, data.period, data.account, data.costCenter, amount, data.reason, actor.id, at);
    event(domainId, "spend", id, "requested", actor, data.reason);
  });
  return id;
}
function availableForSpend(domainId: string, p: string, account: string, center: string) {
  const version = db().prepare(`SELECT id FROM finance_versions WHERE domain_id = ? AND kind = 'budget'
    AND status = 'approved' ORDER BY approved_at DESC LIMIT 1`).get(domainId) as { id: string } | undefined;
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
export function signClose(actor: Actor, domainId: string, p: string, note: string) {
  scope(actor, domainId, true);
  const selected = period(p);
  if (!noteSchema.safeParse(note).success) throw new WorkflowError("Add a short month-end sign-off note.");
  return transaction(() => {
    if (!db().prepare("SELECT 1 FROM finance_ledger_entries WHERE domain_id = ? AND period = ? LIMIT 1").get(domainId, selected))
      throw new WorkflowError("Import ledger entries for this period before signing off.");
    const budget = db().prepare(`SELECT id FROM finance_versions WHERE domain_id = ? AND kind = 'budget'
      AND status = 'approved' ORDER BY approved_at DESC LIMIT 1`).get(domainId) as { id: string } | undefined;
    if (!budget)
      throw new WorkflowError("Approve a budget before signing off.");
    if (!db().prepare("SELECT 1 FROM finance_lines WHERE version_id = ? AND period = ?").get(budget.id, selected))
      throw new WorkflowError("The approved budget has no lines for this period.");
    if (db().prepare("SELECT 1 FROM finance_variances WHERE domain_id = ? AND period = ? AND status = 'open'").get(domainId, selected))
      throw new WorkflowError("Resolve open variances for this period before signing off.");
    if (db().prepare("SELECT 1 FROM finance_spend WHERE domain_id = ? AND period = ? AND status = 'pending'").get(domainId, selected))
      throw new WorkflowError("Decide pending spend requests for this period before signing off.");
    if (db().prepare(`SELECT 1 FROM finance_spend WHERE domain_id = ? AND period = ? AND status = 'approved'
      AND posted_journal IS NULL`).get(domainId, selected))
      throw new WorkflowError("Match approved spend requests to ledger journals before signing off.");
    if (db().prepare("SELECT 1 FROM finance_closes WHERE domain_id = ? AND period = ?").get(domainId, selected))
      throw new WorkflowError("This period is already signed off.", 409);
    const id = randomUUID();
    const forecast = db().prepare(`SELECT id FROM finance_versions WHERE domain_id = ? AND kind = 'forecast'
      AND status = 'approved' ORDER BY approved_at DESC LIMIT 1`).get(domainId) as { id: string } | undefined;
    db().prepare(`INSERT INTO finance_closes
      (id, domain_id, period, note, signed_by, signed_at, budget_version_id, forecast_version_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, domainId, selected, note.trim(), actor.id, new Date().toISOString(), budget.id, forecast?.id ?? null);
    event(domainId, "close", id, "signed", actor, note.trim());
    return id;
  });
}

export function financeDetail(actor: Actor, domainId: string, selectedPeriod?: string, selectedVersionId?: string) {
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
  const closeForPeriod = db().prepare(`SELECT budget_version_id AS budgetId, forecast_version_id AS forecastId
    FROM finance_closes WHERE domain_id = ? AND period = ?`).get(domainId, chosenPeriod) as
    { budgetId: string | null; forecastId: string | null } | undefined;
  const approved = (kind: "budget" | "forecast") => versions.filter((item) => item.kind === kind && item.status === "approved")
    .sort((a, b) => (b.approvedAt || "").localeCompare(a.approvedAt || ""))[0]?.id;
  const budgetId = closeForPeriod?.budgetId || approved("budget");
  const forecastId = closeForPeriod?.forecastId || approved("forecast");
  const actuals = db().prepare(`SELECT account, cost_center AS costCenter,
    SUM(debit_cents - credit_cents) AS actual FROM finance_ledger_entries
    WHERE domain_id = ? AND period = ? GROUP BY account, cost_center`).all(domainId, chosenPeriod) as
    { account: string; costCenter: string; actual: number }[];
  const lines = (id?: string) => id ? db().prepare(`SELECT account, cost_center AS costCenter, amount_cents AS amount
    FROM finance_lines WHERE version_id = ? AND period = ?`).all(id, chosenPeriod) as
    { account: string; costCenter: string; amount: number }[] : [];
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
    const budget = budgets.find((item) => item.account === account && item.costCenter === costCenter)?.amount || 0;
    const forecast = forecasts.find((item) => item.account === account && item.costCenter === costCenter)?.amount || 0;
    return { account, costCenter, actual, budget, forecast, variance: actual - budget };
  }).sort((a, b) => a.account.localeCompare(b.account) || a.costCenter.localeCompare(b.costCenter));
  const variances = db().prepare(`SELECT v.id, v.period, v.account, v.cost_center AS costCenter, v.note, v.status,
    v.assignee_id AS assigneeId, a.name AS assigneeName, v.resolution_note AS resolutionNote,
    v.created_at AS createdAt, u.name AS createdBy FROM finance_variances v
    JOIN users u ON u.id = v.created_by LEFT JOIN users a ON a.id = v.assignee_id
    WHERE v.domain_id = ? ORDER BY v.created_at DESC LIMIT 100`)
    .all(domainId) as { id: string; period: string; account: string; costCenter: string; note: string; status: string;
      assigneeId: string | null; assigneeName: string | null; resolutionNote: string | null; createdAt: string; createdBy: string }[];
  const members = canManage ? db().prepare(`SELECT m.user_id AS id, u.name FROM domain_memberships m
    JOIN users u ON u.id = m.user_id WHERE m.domain_id = ? ORDER BY u.name`).all(domainId) as
    { id: string; name: string }[] : [];
  const spends = db().prepare(`SELECT s.id, s.title, s.period, s.account, s.cost_center AS costCenter, s.amount_cents AS amount,
    s.reason, s.status, s.decision_note AS decisionNote, s.posted_journal AS postedJournal,
    s.requested_at AS requestedAt, u.name AS requestedBy
    FROM finance_spend s JOIN users u ON u.id = s.requested_by WHERE s.domain_id = ? ORDER BY s.requested_at DESC LIMIT 100`)
    .all(domainId) as { id: string; title: string; period: string; account: string; costCenter: string; amount: number;
      reason: string; status: string; decisionNote: string | null; postedJournal: string | null;
      requestedAt: string; requestedBy: string }[];
  const spendsWithAvailability = spends.map((item) => ({ ...item, available: item.status === "pending" ?
    availableForSpend(domainId, item.period, item.account, item.costCenter) : null }));
  const closes = db().prepare(`SELECT c.id, c.period, c.note, c.signed_at AS signedAt, u.name AS signedBy,
    c.budget_version_id AS budgetVersionId, c.forecast_version_id AS forecastVersionId
    FROM finance_closes c JOIN users u ON u.id = c.signed_by WHERE c.domain_id = ? ORDER BY c.period DESC`)
    .all(domainId) as { id: string; period: string; note: string; signedAt: string; signedBy: string;
      budgetVersionId: string | null; forecastVersionId: string | null }[];
  const events = db().prepare(`SELECT e.action, e.entity_kind AS entityKind, e.note, e.created_at AS createdAt,
    u.name AS actorName FROM finance_events e JOIN users u ON u.id = e.actor_id
    WHERE e.domain_id = ? ORDER BY e.id DESC LIMIT 25`).all(domainId) as
    { action: string; entityKind: string; note: string; createdAt: string; actorName: string }[];
  return { domain, actorId: actor.id, canManage, imports, versions, period: chosenPeriod, comparison,
    selectedVersion, planComparison, variances, members, spends: spendsWithAvailability, closes, events, budgetId, forecastId };
}
