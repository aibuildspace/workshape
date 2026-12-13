import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { financeDepartments } from "./finance";
import { workDate } from "./team-tools";
import { canManageDomain, WorkflowError } from "./workflow";
import { libraryToolManifest } from "./tool-manifests";

export const payrollStatuses = libraryToolManifest("payroll-handoff").workflow.states as Record<"draft" | "submitted" | "returned" | "approved" | "paid", string>;
type Status = keyof typeof payrollStatuses;

type Connection = { financeId: string; financeName: string; reviewerId: string; reviewerName: string; revision: number };
type Batch = {
  id: string; payrollId: string; payrollName: string; financeId: string | null; financeName: string | null;
  reviewerId: string | null; reviewerName: string | null; sourceRef: string; payDate: string; payees: number; netCents: number;
  status: Status; revision: number; createdBy: string; editedBy: string; submittedBy: string | null;
  paymentRef: string | null; paidDate: string | null;
};

const reference = z.string().trim().min(2).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9 _.:/#-]*$/, "Enter a valid reference.");
const amount = z.string().trim().regex(/^\d{1,12}(?:\.\d{1,2})?$/, "Enter an AUD amount with up to two decimal places.")
  .transform((value) => {
    const [dollars, cents = ""] = value.split(".");
    return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
  }).pipe(z.number().int().positive());
const batchDetails = z.object({
  payDate: z.iso.date(),
  payees: z.string().regex(/^\d{1,7}$/).transform(Number).pipe(z.number().int().positive()),
  amount,
});
const revision = z.number().int().positive();
const financeInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), revision }).strict(),
  z.object({ action: z.literal("return"), revision, reason: z.string().trim().min(4).max(500) }).strict(),
  z.object({ action: z.literal("record"), revision, paymentRef: reference, paidDate: z.iso.date(), amount }).strict(),
]);

function unavailable() { return new WorkflowError("This payroll workspace or batch is unavailable.", 404); }
function changed() { return new WorkflowError("This batch changed. Reload it before continuing.", 409); }

function toolDepartment(id: string, tool: "payroll-handoff" | "finance-actuals") {
  return db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools t ON t.domain_id = d.id
    WHERE d.id = ? AND t.tool_id = ?`).get(id, tool) as { id: string; name: string } | undefined;
}

export function canUsePayroll(actor: Actor, domainId: string) {
  return (actor.role === "function_owner" || actor.role === "hr") && canManageDomain(actor, domainId);
}

export function canUsePayrollPayments(actor: Actor, domainId: string) {
  return canManageDomain(actor, domainId) && Boolean(toolDepartment(domainId, "finance-actuals"));
}

function payrollScope(actor: Actor, id: string) {
  const domain = toolDepartment(id, "payroll-handoff");
  if (!domain || !canUsePayroll(actor, id)) throw unavailable();
  return domain;
}

function financeScope(actor: Actor, id: string) {
  const domain = toolDepartment(id, "finance-actuals");
  if (!domain || !canManageDomain(actor, id)) throw unavailable();
  return domain;
}

export function payrollDepartments(actor: Actor) {
  if (actor.role !== "hr" && actor.role !== "function_owner") return [];
  return (db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools t ON t.domain_id = d.id
    WHERE t.tool_id = 'payroll-handoff' ORDER BY d.name COLLATE NOCASE`).all() as { id: string; name: string }[])
    .filter(({ id }) => canManageDomain(actor, id));
}

function connection(payrollId: string) {
  return db().prepare(`SELECT c.finance_id AS financeId, f.name AS financeName, c.reviewer_id AS reviewerId,
    reviewer.name AS reviewerName, c.revision FROM payroll_connections c JOIN domains f ON f.id = c.finance_id
    JOIN users reviewer ON reviewer.id = c.reviewer_id WHERE c.payroll_id = ?`).get(payrollId) as Connection | undefined;
}

export function payrollSetupOptions(actor: Actor) {
  if (actor.role !== "function_owner") throw unavailable();
  const reviewers = db().prepare(`SELECT u.id, u.name FROM users u WHERE u.role = 'function_owner' OR EXISTS (
    SELECT 1 FROM domain_memberships m WHERE m.user_id = u.id AND m.domain_id = ? AND m.role = 'admin')
    ORDER BY u.name COLLATE NOCASE`);
  return financeDepartments(actor).map((department) => ({
    ...department, reviewers: (reviewers.all(department.id) as { id: string; name: string }[]).map(({ id, name }) => ({ id, name })),
  }));
}

export function connectPayroll(actor: Actor, payrollId: string, input: unknown) {
  const data = z.object({ financeId: z.uuid(), reviewerId: z.uuid(), revision: z.number().int().nonnegative() }).strict().safeParse(input);
  if (!data.success) throw new WorkflowError("Choose a Finance department and reviewer.");
  return transaction(() => {
    payrollScope(actor, payrollId);
    if (actor.role !== "function_owner") throw unavailable();
    const reviewer = accountById(data.data.reviewerId);
    if (!reviewer || !canUsePayrollPayments(reviewer, data.data.financeId))
      throw new WorkflowError("Choose an administrator from the Finance department.");
    const current = connection(payrollId);
    if ((current?.revision ?? 0) !== data.data.revision) throw new WorkflowError("The connection changed. Reload before editing it.", 409);
    db().prepare(`INSERT INTO payroll_connections (payroll_id, finance_id, reviewer_id, revision, connected_by, connected_at)
      VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(payroll_id) DO UPDATE SET finance_id = excluded.finance_id,
      reviewer_id = excluded.reviewer_id, revision = payroll_connections.revision + 1,
      connected_by = excluded.connected_by, connected_at = excluded.connected_at`)
      .run(payrollId, data.data.financeId, data.data.reviewerId, actor.id, new Date().toISOString());
  });
}

const batchSelect = `SELECT b.id, b.payroll_id AS payrollId, p.name AS payrollName, b.finance_id AS financeId,
  f.name AS financeName, b.reviewer_id AS reviewerId, reviewer.name AS reviewerName, b.source_ref AS sourceRef,
  b.pay_date AS payDate, b.payees, b.net_cents AS netCents, b.status, b.revision, b.created_by AS createdBy,
  b.edited_by AS editedBy, b.submitted_by AS submittedBy, b.payment_ref AS paymentRef, b.paid_date AS paidDate
  FROM payroll_batches b JOIN domains p ON p.id = b.payroll_id LEFT JOIN domains f ON f.id = b.finance_id
  LEFT JOIN users reviewer ON reviewer.id = b.reviewer_id`;

export function payrollBatch(actor: Actor, side: "payroll" | "finance", domainId: string, id: string) {
  if (side === "payroll") payrollScope(actor, domainId);
  else financeScope(actor, domainId);
  const filter = side === "payroll" ? "b.payroll_id = ?" : "b.finance_id = ? AND b.status <> 'draft'";
  const batch = db().prepare(batchSelect + ` WHERE ${filter} AND b.id = ?`).get(domainId, id) as Batch | undefined;
  if (!batch) throw unavailable();
  return batch;
}

export function payrollWorkspace(actor: Actor, side: "payroll" | "finance", domainId: string, selectedId?: string) {
  const domain = side === "payroll" ? payrollScope(actor, domainId) : financeScope(actor, domainId);
  const selected = selectedId === undefined ? undefined : payrollBatch(actor, side, domainId, selectedId);
  const filter = side === "payroll" ? "b.payroll_id = ?" : "b.finance_id = ? AND b.status <> 'draft'";
  const list = selected ? [] : (db().prepare(batchSelect + ` WHERE ${filter}
    ORDER BY CASE b.status WHEN 'submitted' THEN 0 WHEN 'approved' THEN 1 WHEN 'returned' THEN 2 ELSE 3 END,
    b.pay_date DESC, b.updated_at DESC LIMIT 100`).all(domainId) as Batch[]);
  const events = selected ? db().prepare(`SELECT e.id, e.action, u.name AS actorName, e.note,
    e.occurred_at AS at, e.pay_date AS payDate, e.payees, e.net_cents AS netCents
    FROM payroll_batch_events e JOIN users u ON u.id = e.actor_id WHERE e.batch_id = ? ORDER BY e.id DESC`).all(selected.id) as
    { id: number; action: string; actorName: string; note: string; at: string; payDate: string; payees: number; netCents: number }[] : [];
  return { domain, list, selected, events, connection: side === "payroll" ? connection(domainId) : undefined };
}

function record(actor: Actor, batchId: string, action: string, note = "") {
  db().prepare(`INSERT INTO payroll_batch_events (batch_id, action, actor_id, occurred_at, pay_date, payees, net_cents, note)
    SELECT id, ?, ?, ?, pay_date, payees, net_cents, ? FROM payroll_batches WHERE id = ?`)
    .run(action, actor.id, new Date().toISOString(), note, batchId);
}

export function createPayrollBatch(actor: Actor, domainId: string, input: unknown) {
  const parsed = batchDetails.extend({ sourceRef: reference }).strict().safeParse(input);
  if (!parsed.success) throw new WorkflowError("Enter a run reference, pay date, payee count, and positive AUD net total.");
  const data = parsed.data;
  return transaction(() => {
    payrollScope(actor, domainId);
    const existing = db().prepare(batchSelect + " WHERE b.payroll_id = ? AND b.source_ref = ?")
      .get(domainId, data.sourceRef) as Batch | undefined;
    if (existing) {
      if (existing.createdBy === actor.id && existing.status === "draft" && existing.payDate === data.payDate &&
        existing.payees === data.payees && existing.netCents === data.amount) return existing.id;
      throw new WorkflowError("This payroll run is already recorded in this department. Open its existing batch.", 409);
    }
    const id = randomUUID();
    db().prepare(`INSERT INTO payroll_batches (id, payroll_id, source_ref, pay_date, payees, net_cents,
      status, created_by, edited_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`)
      .run(id, domainId, data.sourceRef, data.payDate, data.payees, data.amount, actor.id, actor.id, new Date().toISOString());
    record(actor, id, "Draft created");
    return id;
  });
}

export function submitPayrollBatch(actor: Actor, domainId: string, id: string, input: unknown) {
  const parsed = batchDetails.extend({ revision, send: z.boolean() }).strict().safeParse(input);
  if (!parsed.success) throw new WorkflowError("Enter a pay date, payee count, and positive AUD net total.");
  const data = parsed.data;
  return transaction(() => {
    const row = payrollBatch(actor, "payroll", domainId, id);
    if (row.revision !== data.revision || (row.status !== "draft" && !(row.status === "returned" && data.send))) throw changed();
    const configured = connection(domainId);
    const routing = row.financeId && row.financeId !== configured?.financeId ? row : configured;
    const editorId = row.payDate === data.payDate && row.netCents === data.amount && row.payees === data.payees ? row.editedBy : actor.id;
    if (data.send) {
      if (!routing?.financeId) throw new WorkflowError("Connect this Payroll department to Finance before sending a batch.", 409);
      const reviewer = routing.reviewerId && accountById(routing.reviewerId);
      if (!reviewer || !canUsePayrollPayments(reviewer, routing.financeId) || [actor.id, row.createdBy, editorId].includes(reviewer.id))
        throw new WorkflowError("Choose a Finance reviewer who did not prepare or send this batch in Payroll settings.", 409);
    }
    db().prepare(`UPDATE payroll_batches SET pay_date = ?, payees = ?, net_cents = ?, status = ?,
      finance_id = ?, reviewer_id = ?, edited_by = ?, submitted_by = ?, revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(data.payDate, data.payees, data.amount, data.send ? "submitted" : "draft",
        data.send ? routing!.financeId : null, data.send ? routing!.reviewerId : null,
        editorId, data.send ? actor.id : null, new Date().toISOString(), id);
    record(actor, id, data.send ? "Sent to Finance" : "Draft updated");
  });
}

export function mayProcessPayroll(actor: Actor, row: Batch) {
  return ![row.createdBy, row.editedBy, row.submittedBy].includes(actor.id);
}

export function processPayrollPayment(actor: Actor, domainId: string, id: string, input: unknown) {
  const parsed = financeInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Check the payment reference, actual payment date, and AUD amount, or enter a return reason.");
  const data = parsed.data;
  return transaction(() => {
    const row = payrollBatch(actor, "finance", domainId, id);
    if (!mayProcessPayroll(actor, row)) throw new WorkflowError("Another Finance administrator must act on a batch you prepared or sent.", 403);
    if (row.revision !== data.revision || row.status !== (data.action === "record" ? "approved" : "submitted")) throw changed();
    if (data.action === "record") {
      if (data.amount !== row.netCents) throw new WorkflowError("The recorded amount must match the approved net total.");
      if (data.paidDate > workDate()) throw new WorkflowError("Enter the date the payment was made.");
      if (db().prepare("SELECT 1 FROM payroll_batches WHERE finance_id = ? AND payment_ref = ?").get(domainId, data.paymentRef))
        throw new WorkflowError("This payment reference is already recorded in this Finance department.", 409);
    }
    db().prepare(`UPDATE payroll_batches SET status = ?, payment_ref = ?, paid_date = ?, revision = revision + 1,
      updated_at = ? WHERE id = ?`).run(data.action === "approve" ? "approved" : data.action === "return" ? "returned" : "paid",
      data.action === "record" ? data.paymentRef : null, data.action === "record" ? data.paidDate : null, new Date().toISOString(), id);
    record(actor, id, data.action === "approve" ? "Approved for payment" :
      data.action === "return" ? "Returned to Payroll" : "Payment recorded", data.action === "return" ? data.reason : "");
  });
}

export function assignedPayrollWork(actor: Actor) {
  const rows = db().prepare(batchSelect + ` WHERE (b.reviewer_id = ? AND b.status IN ('submitted','approved'))
    OR (b.submitted_by = ? AND b.status = 'returned')`).all(actor.id, actor.id) as Batch[];
  return rows.flatMap((row) => {
    if (row.status === "returned") return canUsePayroll(actor, row.payrollId) && toolDepartment(row.payrollId, "payroll-handoff")
      ? [{ id: row.id, domainId: row.payrollId, title: row.sourceRef, detail: "Review returned payroll batch",
        due: row.payDate, href: `/payroll/${row.payrollId}?batch=${row.id}` }] : [];
    if (!row.financeId || !canUsePayrollPayments(actor, row.financeId) || !mayProcessPayroll(actor, row)) return [];
    return [{ id: row.id, domainId: row.financeId, title: row.sourceRef,
      detail: row.status === "submitted" ? "Review payroll batch" : "Record payroll payment",
      due: row.payDate, href: `/finance/${row.financeId}/payroll?batch=${row.id}` }];
  });
}
