import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, joinOrStartTransaction, transaction } from "./db";
import { financeDepartments, postFinanceJournal, type FinanceJournalLine } from "./finance";
import { approvalLines, components, mappingInput, paymentLines, rateInput, reversalLines,
  type Mapping, type Plan, type Source, type Statement } from "./payroll-posting";
import { moneyRound } from "./hris-fields";
import { workDate } from "./team-tools";
import { canManageDomain, WorkflowError } from "./workflow";
import { libraryToolManifest } from "./tool-manifests";

export const payrollStatuses = libraryToolManifest("payroll-handoff").workflow.states as Record<"draft" | "submitted" | "returned" | "approved" | "paid" | "reversed", string>;
type Status = keyof typeof payrollStatuses;

type Connection = { financeId: string; financeName: string; reviewerId: string; reviewerName: string; revision: number };
type Batch = {
  id: string; payrollId: string; payrollName: string; financeId: string | null; financeName: string | null;
  reviewerId: string | null; reviewerName: string | null; sourceRef: string; payDate: string; payees: number; netCents: number;
  status: Status; revision: number; createdBy: string; editedBy: string; submittedBy: string | null;
  currency:string; country:string|null;
  paymentRef: string | null; paidDate: string | null;
};

const reference = z.string().trim().min(2).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9 _.:/#-]*$/, "Enter a valid reference.");
const amount = z.string().trim().regex(/^\d{1,12}(?:\.\d{1,2})?$/, "Enter an amount with up to two decimal places.")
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
  z.strictObject({action:z.literal("prepare"),revision,mapId:z.number().int().positive(),rate:rateInput}),
  z.strictObject({action:z.literal("reverse"),revision,date:z.iso.date(),reason:z.string().trim().min(4).max(500)}),
  z.object({ action: z.literal("approve"), revision }).strict(),
  z.object({ action: z.literal("return"), revision, reason: z.string().trim().min(4).max(500) }).strict(),
  z.object({ action: z.literal("record"), revision, paymentRef: reference, paidDate: z.iso.date(), amount, bankAmount:amount.optional() }).strict(),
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
  const current = accountById(actor.id);
  const domain = toolDepartment(id, "payroll-handoff");
  if (!current || !domain || !canUsePayroll(current, id)) throw unavailable();
  return domain;
}

function financeScope(actor: Actor, id: string) {
  const current = accountById(actor.id);
  const domain = toolDepartment(id, "finance-actuals");
  if (!current || !domain || !canManageDomain(current, id)) throw unavailable();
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
  if (accountById(actor.id)?.role !== "function_owner") throw unavailable();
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
    if (accountById(actor.id)?.role !== "function_owner") throw unavailable();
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
  b.pay_date AS payDate, b.payees, b.net_cents AS netCents, COALESCE(s.currency,'AUD') AS currency, s.country,
  CASE WHEN rev.batch_id IS NULL THEN b.status ELSE 'reversed' END AS status, b.revision, b.created_by AS createdBy,
  b.edited_by AS editedBy, b.submitted_by AS submittedBy, b.payment_ref AS paymentRef, b.paid_date AS paidDate
  FROM payroll_batches b JOIN domains p ON p.id = b.payroll_id LEFT JOIN domains f ON f.id = b.finance_id
  LEFT JOIN users reviewer ON reviewer.id = b.reviewer_id LEFT JOIN payroll_sources s ON s.batch_id=b.id
  LEFT JOIN payroll_journals rev ON rev.batch_id=b.id AND rev.kind='reversal' `;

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
    ORDER BY CASE WHEN rev.batch_id IS NOT NULL THEN 3 WHEN b.status='submitted' THEN 0 WHEN b.status='approved' THEN 1 WHEN b.status='returned' THEN 2 ELSE 3 END,
    b.pay_date DESC, b.updated_at DESC LIMIT 100`).all(domainId) as Batch[]);
  const events = selected ? db().prepare(`SELECT e.id, e.action, u.name AS actorName, e.note,
    e.occurred_at AS at, e.pay_date AS payDate, e.payees, e.net_cents AS netCents
    FROM payroll_batch_events e JOIN users u ON u.id = e.actor_id WHERE e.batch_id = ? ORDER BY e.id DESC`).all(selected.id) as
    { id: number; action: string; actorName: string; note: string; at: string; payDate: string; payees: number; netCents: number }[] : [];
  const mappings = side==="finance" ? accountMaps(domainId) : [];
  const posting = side==="finance" && selected?.country ? postingReview(selected,domainId,mappings) : null;
  return { domain, list, selected, events, mappings, posting, connection: side === "payroll" ? connection(domainId) : undefined };
}

function record(actor: Actor, batchId: string, action: string, note = "") {
  db().prepare(`INSERT INTO payroll_batch_events (batch_id, action, actor_id, occurred_at, pay_date, payees, net_cents, note)
    SELECT id, ?, ?, ?, pay_date, payees, net_cents, ? FROM payroll_batches WHERE id = ?`)
    .run(action, actor.id, new Date().toISOString(), note, batchId);
}

export function createPayrollBatch(actor: Actor, domainId: string, input: unknown) {
  const parsed = batchDetails.extend({ sourceRef: reference }).strict().safeParse(input);
  if (!parsed.success) throw new WorkflowError("Enter a run reference, pay date, payee count, and positive net total.");
  const data = parsed.data;
  return joinOrStartTransaction(() => {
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
  if (!parsed.success) throw new WorkflowError("Enter a pay date, payee count, and positive net total.");
  const data = parsed.data;
  return transaction(() => {
    const row = payrollBatch(actor, "payroll", domainId, id);
    if (row.revision !== data.revision || (row.status !== "draft" && !(row.status === "returned" && data.send))) throw changed();
    const configured = connection(domainId);
    const routing = row.financeId && row.financeId !== configured?.financeId ? row : configured;
    const editorId = row.payDate === data.payDate && row.netCents === data.amount && row.payees === data.payees ? row.editedBy : actor.id;
    if (row.country && (row.payDate!==data.payDate || row.payees!==data.payees || row.netCents!==data.amount))
      throw new WorkflowError("The issued HRIS statement fixes the date, payee and amount.");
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
  return actor.id===row.reviewerId && ![row.createdBy, row.editedBy, row.submittedBy].includes(actor.id);
}

function accountMaps(domainId:string, id?:number) {
  const rows=db().prepare(`SELECT m.id,m.country,m.entity,m.cost_center AS costCenter,m.currency,a.component,a.account
    FROM payroll_account_maps m JOIN payroll_accounts a ON a.map_id=m.id
    WHERE m.finance_id=? AND m.id IN (SELECT MAX(id) FROM payroll_account_maps
      WHERE finance_id=? AND (? IS NULL OR id=?) GROUP BY country,entity,cost_center) ORDER BY m.id DESC`)
    .all(domainId,domainId,id??null,id??null) as (Omit<Mapping,"accounts"> & {component:typeof components[number];account:string})[];
  const result=new Map<number,Mapping>();
  for (const {component,account,...mapping} of rows) {
    if (!result.has(mapping.id)) result.set(mapping.id,{...mapping,accounts:{} as Mapping["accounts"]});
    result.get(mapping.id)!.accounts[component]=account;
  }
  return [...result.values()];
}

export function configurePayrollAccounts(actor:Actor,domainId:string,input:unknown) {
  const parsed=mappingInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Check the country, reporting currency, entity, cost centre and all account codes.");
  const {country,currency,entity,costCenter,accounts,base}=parsed.data;
  const control=[accounts.payable,accounts.bank,accounts.provision,accounts.deductions,accounts.contributions];
  if (new Set(control.map(c=>c.toUpperCase())).size!==control.length ||
      [accounts.work,accounts.annual,accounts.personal,accounts.holiday,accounts.loading,accounts.employer,accounts.accrual,accounts.exchange]
        .some(code=>control.some(c=>c.toUpperCase()===code.toUpperCase())))
    throw new WorkflowError("Use separate accounts for each payable, the bank and leave provision. Keep them separate from expense accounts.");
  return transaction(()=>{
    financeScope(actor,domainId);
    const current=db().prepare(`SELECT id FROM payroll_account_maps WHERE finance_id=? AND country=? AND entity=? AND cost_center=? ORDER BY id DESC LIMIT 1`)
      .get(domainId,country,entity,costCenter);
    if ((current?.id??0)!==base) throw new WorkflowError("This mapping changed or already exists. Open the latest version.",409);
    if (db().prepare("SELECT 1 FROM payroll_account_maps WHERE finance_id=? AND currency<>?").get(domainId,currency))
      throw new WorkflowError("Use the same reporting currency for this Finance department.");
    const id=Number(db().prepare(`INSERT INTO payroll_account_maps (finance_id,country,entity,cost_center,currency,created_by,created_at)
      VALUES (?,?,?,?,?,?,?)`).run(domainId,country,entity,costCenter,currency,actor.id,new Date().toISOString()).lastInsertRowid);
    const insert=db().prepare("INSERT INTO payroll_accounts (map_id,component,account) VALUES (?,?,?)");
    for (const key of components) insert.run(id,key,accounts[key]);
    return id;
  });
}

type JournalKind = "approval"|"payment"|"reversal";
const journalRef=(batchId:string,kind:JournalKind)=>"PAY-"+batchId+"-"+kind;
function post(actor:Actor,domainId:string,id:string,kind:JournalKind,date:string,lines:FinanceJournalLine[],bank:number|null=null) {
  const result=postFinanceJournal(actor,domainId,journalRef(id,kind),date.slice(0,7),lines);
  db().prepare("INSERT INTO payroll_journals (batch_id,kind,import_id,posting_date,bank_amount) VALUES (?,?,?,?,?)")
    .run(id,kind,result.id,date,bank);
}

function postingReview(row:Batch,domainId:string,mappings:Mapping[]) {
  const source=db().prepare(`SELECT s.country,s.currency,s.period_end AS periodEnd,s.leave_open AS leaveOpen,s.leave_close AS leaveClose,
    h.statement,h.pay_date AS payDate FROM payroll_sources s JOIN hr_statements h ON h.id=s.statement_id
    WHERE s.batch_id=? AND h.domain_id=?`).get(row.id,row.payrollId) as (Source & {statement:string;payDate:string})|undefined;
  if (!source) throw unavailable();
  const pay=JSON.parse(source.statement) as Statement;
  if (pay.currency!==row.currency || pay.net!==row.netCents || pay.end!==source.periodEnd || row.payees!==1 || source.payDate!==row.payDate)
    throw new WorkflowError("The payroll batch does not match the issued statement.");
  const saved=db().prepare("SELECT map_id AS mapId,rate FROM payroll_posting_plans WHERE batch_id=?").get(row.id) as
    {mapId:number;rate:string}|undefined;
  const mapping=saved && accountMaps(domainId,saved.mapId)[0];
  if (saved && (!mapping || mapping.country!==source.country)) throw unavailable();
  const plan:Plan|null=saved && mapping ? {...mapping,rate:saved.rate} : null;
  const outdated=!!plan && row.status==="submitted" && !mappings.some(m=>m.id===plan.id);
  const preview=plan ? approvalLines(pay,source,plan) : [];
  const headers=db().prepare(`SELECT kind,import_id AS importId,posting_date AS date,bank_amount AS bank
    FROM payroll_journals WHERE batch_id=? ORDER BY rowid`).all(row.id) as
    {kind:JournalKind;importId:string;date:string;bank:number|null}[];
  const journals=headers.map(h=>{
    const ref=journalRef(row.id,h.kind);
    const lines=db().prepare(`SELECT account,cost_center AS center,description,debit_cents AS debit,credit_cents AS credit
      FROM finance_ledger_entries WHERE domain_id=? AND import_id=? AND journal=? AND period=? ORDER BY id`)
      .all(domainId,h.importId,ref,h.date.slice(0,7)) as FinanceJournalLine[];
    return {...h,ref,lines};
  });
  const originals=journals.filter(j=>j.kind!=="reversal").flatMap(j=>j.lines);
  const matches=journals.every(j=>{
    if (!plan) return false;
    const expected=j.kind==="approval" ? preview : j.kind==="payment" ? paymentLines(pay.net,j.bank!,plan) : reversalLines(originals);
    if (j.kind==="approval" && j.date!==source.periodEnd) return false;
    if (j.kind==="payment" && (j.date!==row.paidDate || !j.bank || (plan.currency===row.currency && j.bank!==pay.net))) return false;
    return j.lines.length===expected.length && expected.every((e,i)=>{
      const l=j.lines[i];
      return e.account===l.account && e.center===l.center && e.description===l.description && e.debit===l.debit && e.credit===l.credit;
    });
  });
  const paid=!!row.paymentRef;
  const posted=["approved","paid","reversed"].includes(row.status);
  const reconciled=matches && journals.some(j=>j.kind==="approval")===posted &&
    journals.some(j=>j.kind==="payment")===paid && journals.some(j=>j.kind==="reversal")===(row.status==="reversed");
  return {periodEnd:source.periodEnd,gross:pay.gross,employer:pay.employer,deductions:pay.deductions,
    leaveMovement:source.leaveClose-source.leaveOpen,plan,outdated,preview,journals,reconciled};
}

export function processPayrollPayment(actor: Actor, domainId: string, id: string, input: unknown) {
  const parsed = financeInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Check the amounts, exchange rate, dates, reference or reason.");
  const data = parsed.data;
  return transaction(() => {
    const row = payrollBatch(actor, "finance", domainId, id);
    if (!mayProcessPayroll(actor, row)) throw new WorkflowError("Another Finance administrator is required. Only the assigned independent reviewer can act.", 403);
    if (row.revision!==data.revision) throw changed();
    const at=new Date().toISOString();
    const maps=row.country ? accountMaps(domainId) : [];
    if (data.action==="prepare") {
      if (row.status!=="submitted" || !row.country) throw changed();
      const map=maps.find(m=>m.id===data.mapId && m.country===row.country);
      if (!map) throw new WorkflowError("Choose a current account mapping for this country.");
      if (map.currency===row.currency && Number(data.rate)!==1) throw new WorkflowError("Use a rate of 1 for the same currency.");
      db().prepare(`INSERT INTO payroll_posting_plans (batch_id,map_id,rate,prepared_by,prepared_at) VALUES (?,?,?,?,?)
        ON CONFLICT(batch_id) DO UPDATE SET map_id=excluded.map_id,rate=excluded.rate,prepared_by=excluded.prepared_by,prepared_at=excluded.prepared_at`)
        .run(id,map.id,data.rate,actor.id,at);
      postingReview(row,domainId,maps);
      db().prepare("UPDATE payroll_batches SET revision=revision+1,updated_at=? WHERE id=?").run(at,id);
      record(actor,id,"Journal prepared",`Mapping v${map.id} · ${data.rate} ${map.currency} per ${row.currency}`);
      return;
    }
    const review=row.country ? postingReview(row,domainId,maps) : null;
    if (review && !review.reconciled) throw new WorkflowError("Ledger entries do not reconcile. Check the posted journals before proceeding.");
    if (data.action==="reverse") {
      if (!review || !["approved","paid"].includes(row.status)) throw changed();
      if (data.date>workDate() || review.journals.some(j=>j.date>data.date))
        throw new WorkflowError("Choose a reversal date from the last posting through today.");
      post(actor,domainId,id,"reversal",data.date,reversalLines(review.journals.flatMap(j=>j.lines)));
      db().prepare("UPDATE payroll_batches SET revision=revision+1,updated_at=? WHERE id=?").run(at,id);
      record(actor,id,"Journals reversed",data.reason);
      return;
    }
    if (row.status !== (data.action === "record" ? "approved" : "submitted")) throw changed();
    if (data.action==="return") db().prepare("DELETE FROM payroll_posting_plans WHERE batch_id=?").run(id);
    if (data.action==="approve" && review) {
      if (!review.plan || review.outdated) throw new WorkflowError("Prepare and review the journal with the current account mapping.");
      post(actor,domainId,id,"approval",review.periodEnd,review.preview);
    }
    if (data.action === "record") {
      if (data.amount !== row.netCents) throw new WorkflowError("The recorded amount must match the approved net total.");
      if (data.paidDate > workDate()) throw new WorkflowError("Enter the date the payment was made.");
      if (db().prepare("SELECT 1 FROM payroll_batches WHERE finance_id = ? AND payment_ref = ?").get(domainId, data.paymentRef))
        throw new WorkflowError("This payment reference is already recorded in this Finance department.", 409);
      if (review) {
        if (!review.plan || data.paidDate<review.periodEnd) throw new WorkflowError("Check the journal and payment date against the payroll period.");
        const same=review.plan.currency===row.currency;
        const bank=same ? row.netCents : data.bankAmount;
        if (!bank || moneyRound(bank,review.plan.currency)!==bank || (same && data.bankAmount!==undefined && data.bankAmount!==bank))
          throw new WorkflowError("Enter the actual bank debit in the reporting currency.");
        post(actor,domainId,id,"payment",data.paidDate,paymentLines(row.netCents,bank,review.plan),bank);
      }
    }
    db().prepare(`UPDATE payroll_batches SET status = ?, payment_ref = ?, paid_date = ?, revision = revision + 1,
      updated_at = ? WHERE id = ?`).run(data.action === "approve" ? "approved" : data.action === "return" ? "returned" : "paid",
      data.action === "record" ? data.paymentRef : null, data.action === "record" ? data.paidDate : null, at, id);
    record(actor, id, data.action === "approve" ? "Approved for payment" :
      data.action === "return" ? "Returned to Payroll" : "Payment recorded", data.action === "return" ? data.reason : "");
  });
}

export function assignedPayrollWork(actor: Actor) {
  const rows = db().prepare(batchSelect + ` WHERE (rev.batch_id IS NULL AND b.reviewer_id = ? AND b.status IN ('submitted','approved'))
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
