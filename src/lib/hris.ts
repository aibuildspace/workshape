import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { createPayrollBatch } from "./payroll";
import { teamToolScope, workDate } from "./team-tools";
import { canReadDomain, WorkflowError } from "./workflow";
import { countryFor, dateField, hrCommand, isWork, moneyRound, nextDay, period, serviceTemplate, type Command, type Rules, type ServicePlan } from "./hris-fields";
import { balance, calculatePay, conditions, ensureCovered, hash, serviceCredit, timeDays, totalHours,
  type Adjustment, type Contract, type Entry, type Ledger, type Policy } from "./hris-calculations";

const denied = () => new WorkflowError("This HRIS record is unavailable or you do not have access.", 404);
const stale = () => new WorkflowError("Records changed. Refresh and review the latest details before continuing.", 409);
const now = () => new Date().toISOString();
export function hrAccess(actor: Actor, domainId: string, admin = false) {
  const user = accountById(actor.id);
  if (!user || !z.uuid().safeParse(domainId).success) throw denied();
  const domain = teamToolScope(user, domainId, "hris");
  const owner = user.role === "function_owner";
  const hr = owner || (domain.canManage && user.role === "hr");
  if (admin && !hr) throw denied();
  return { user, domain, hr, owner };
}

function roster(domainId: string) {
  return db().prepare(`SELECT u.id, u.name, u.manager_id AS managerId, m.name AS manager, u.job_title AS role
    FROM users u LEFT JOIN users m ON m.id = u.manager_id WHERE u.role = 'function_owner' OR EXISTS
    (SELECT 1 FROM domain_memberships dm WHERE dm.user_id=u.id AND dm.domain_id=?) ORDER BY u.name`)
    .all(domainId) as { id: string; name: string; managerId: string | null; manager: string | null; role: string }[];
}

function policies(domainId: string) {
  const rows = db().prepare(`SELECT p.id,p.region,p.effective,p.state,p.base_id AS base,u.name AS author,
    p.proposed_at AS created,v.name AS reviewer,p.reviewed_at AS reviewed,
    r.currency,r.annual,r.personal,r.contribution,r.loading,r.holiday_rate AS holidayRate,r.cap,r.source,r.published,r.evidence
    FROM hr_policies p JOIN hr_policy_rules r ON r.policy_id=p.id
    JOIN users u ON u.id=p.proposed_by LEFT JOIN users v ON v.id=p.reviewed_by
    WHERE p.domain_id=? ORDER BY p.effective DESC,p.id DESC`).all(domainId) as (Omit<Policy,"rules"> & Omit<Rules,"holidays"|"service">)[];
  const holidays = db().prepare(`SELECT h.policy_id AS id,h.day,h.name FROM hr_policy_holidays h
    JOIN hr_policies p ON p.id=h.policy_id WHERE p.domain_id=? ORDER BY h.day`).all(domainId) as
    { id: number; day: string; name: string }[];
  const calendars = new Map<number, Rules["holidays"]>();
  for (const {id,day,name} of holidays) {
    if (!calendars.has(id)) calendars.set(id,[]);
    calendars.get(id)!.push({day,name});
  }
  const bands = db().prepare(`SELECT s.policy_id AS id,s.method,s.qualifying_months AS qualifyingMonths,
    s.attendance,s.weekly_days AS weeklyDays,s.weekly_hours AS weeklyHours,b.month,b.days
    FROM hr_service_plans s JOIN hr_service_bands b ON b.policy_id=s.policy_id
    JOIN hr_policies p ON p.id=s.policy_id WHERE p.domain_id=? ORDER BY b.month`).all(domainId) as
    (Omit<ServicePlan,"bands"> & {id:number;month:number;days:number})[];
  const plans = new Map<number,ServicePlan>();
  for (const {id,month,days,...plan} of bands) {
    if (!plans.has(id)) plans.set(id,{...plan,bands:[]});
    plans.get(id)!.bands.push({month,days});
  }
  return rows.map(({id,region,effective,state,base,author,created,reviewer,reviewed,...rates}) => ({
    id,region,effective,state,base,author,created,reviewer,reviewed,rules:{ ...rates,holidays:calendars.get(id) ?? [],service:plans.get(id) },
  }));
}

function ledger(domainId: string, userId: string, rules: Policy[]): Ledger {
  const rows = db().prepare(`SELECT t.id,t.effective,t.region,t.terms,u.name AS author,t.created_at AS created
    FROM hr_terms t JOIN users u ON u.id=t.created_by WHERE t.domain_id=? AND t.user_id=? ORDER BY t.effective DESC`)
    .all(domainId, userId) as { terms: string }[];
  const adjustments = db().prepare(`SELECT a.id,a.kind,a.hours,a.effective,a.reason,u.name AS author,g.cycle AS serviceCycle FROM hr_adjustments a
    LEFT JOIN hr_service_grants g ON g.adjustment_id=a.id
    JOIN users u ON u.id=a.created_by WHERE a.domain_id=? AND a.user_id=? ORDER BY a.id DESC`).all(domainId, userId) as Adjustment[];
  const entries = db().prepare(`SELECT id, user_id AS userId,manager_id AS managerId,kind,start,end,days,state,
    submitted_at AS submitted,decision,decided_at AS decided,cancelled_at AS cancelled,
    (SELECT reason FROM hr_corrections WHERE entry_id=hr_time.id) AS correction FROM hr_time
    WHERE domain_id=? AND user_id=? ORDER BY id DESC`).all(domainId, userId) as (Omit<Entry,"days"> & { days: string })[];
  return { terms: rows.map(({ terms, ...row }) => ({ ...row, ...JSON.parse(terms) } as Contract)), policies: rules,
    adjustments, entries: entries.map(e => ({ ...e, days: JSON.parse(e.days) as Entry["days"] })) };
}

function letters(domainId: string, userId: string) {
  return db().prepare(`SELECT d.id,d.title,d.body,d.created_at AS created,u.name AS author
    FROM hr_documents d JOIN users u ON u.id=d.created_by WHERE d.domain_id=? AND d.user_id=? ORDER BY d.id DESC`)
    .all(domainId,userId) as { id: number; title: string; body: string; created: string; author: string }[];
}

type Statement = ReturnType<typeof calculatePay>;
function statements(domainId: string, userId: string) {
  const rows = db().prepare(`SELECT s.id,s.pay_date AS payDate,s.statement,s.batch_id AS batchId,u.name AS author,
    (SELECT b.source_ref FROM payroll_batches b WHERE b.id=s.batch_id) AS batchRef,
    EXISTS(SELECT 1 FROM payroll_journals j WHERE j.batch_id=s.batch_id AND j.kind='reversal') AS reversed,
    s.created_at AS created FROM hr_statements s JOIN users u ON u.id=s.created_by WHERE s.domain_id=? AND s.user_id=?
    ORDER BY s.start DESC`).all(domainId, userId) as {
      id: number; payDate: string; statement: string; batchId: string | null; batchRef: string | null; reversed:number; author: string; created: string }[];
  return rows.map(({ statement, ...row }) => ({ ...row, ...JSON.parse(statement) as Statement }));
}
function unlocked(domainId: string, userId: string, start: string, end: string) {
  if (db().prepare("SELECT 1 FROM hr_statements WHERE domain_id=? AND user_id=? AND start<=? AND end>=?")
    .get(domainId, userId, end, start)) throw new WorkflowError("This period has an issued pay statement and is locked.");
}

function checkGrantHistory(book:Ledger, start:string, end:string) {
  if (book.adjustments.some(a=>a.serviceCycle && a.effective>=start && a.effective<=end))
    throw new WorkflowError("A recorded service grant uses these rules or terms. Choose a later effective date.");
}

function impact(domainId: string, proposal: Policy, all: Policy[]) {
  const prior = all.find(p => p.state === "approved" && p.region === proposal.region);
  const outdated = proposal.base !== (prior?.id ?? null);
  const changes = [...all.filter(p => p.id !== proposal.id), { ...proposal, state: "approved" as const }]
    .sort((a,b) => b.effective.localeCompare(a.effective) || b.id - a.id);
  const people = db().prepare(`SELECT DISTINCT user_id AS id FROM hr_terms WHERE domain_id=? AND region=?`)
    .all(domainId,proposal.region) as { id: string }[];
  let affected = 0, liabilityDelta = 0, contributionDelta = 0;
  const asOf = proposal.effective > workDate() ? proposal.effective : workDate();
  let blocker = outdated ? "A later policy was approved. Decline this draft and prepare a fresh proposal." : "";
  for (const { id } of people) {
    const before = ledger(domainId, id, all);
    const after = { ...before, policies: changes };
    const relevant = before.terms.flatMap((term,i) => {
      const start = term.effective > proposal.effective ? term.effective : proposal.effective;
      const end = i ? nextDay(before.terms[i-1].effective,-1) : "2200-12-31";
      return term.region === proposal.region && start <= end ? [{ start,end }] : [];
    });
    if (!relevant.length) continue;
    affected++;
    const terms = before.terms.find(t => t.effective <= asOf);
    if (terms) {
      liabilityDelta += balance(after, asOf)!.liability - balance(before, asOf)!.liability;
      if (terms.region === proposal.region) contributionDelta += moneyRound(terms.rate * terms.schedule.reduce((a,b) => a+b,0) *
        (proposal.rules.contribution - (prior?.rules.contribution ?? 0)),proposal.rules.currency);
    }
    try {
      for (const { start,end } of relevant) {
        unlocked(domainId,id,start,end);
        checkGrantHistory(before,start,end);
      }
      ensureCovered(after,asOf);
      for (const e of before.entries) {
        if (e.end < proposal.effective || !["approved","pending"].includes(e.state) || isWork(e.kind)) continue;
        for (let d = e.start; d <= e.end; d = nextDay(d)) {
          if (Boolean(conditions(before,d).holiday) !== Boolean(conditions(after,d).holiday))
            throw new WorkflowError("A booked absence crosses a changed holiday. Resolve the booking before approval.");
        }
      }
    } catch (error) { if (!(error instanceof WorkflowError)) throw error; blocker = error.message; }
  }
  const result = { affected, asOf, liabilityDelta, contributionDelta, blocker };
  return { ...result, fingerprint: hash([proposal.id, result]) };
}

function managerFor(person: Actor, domainId: string) {
  const manager = person.manager_id && accountById(person.manager_id);
  return manager && manager.role === "manager" && manager.id !== person.id && canReadDomain(manager,domainId) ? manager : null;
}

export function hrWorkspace(actor: Actor, domainId: string, rawDay?: unknown, selected?: unknown) {
  const { user, domain, hr, owner } = hrAccess(actor, domainId);
  const today = workDate();
  const day = dateField.safeParse(rawDay).data ?? today;
  const all = policies(domainId);
  const people = roster(domainId);
  const profile = (id: string) => {
    const book = ledger(domainId,id,all);
    const latest = book.terms[0];
    const current = book.terms.find(t => t.effective <= day);
    const currentBalance = balance(book,day);
    const projected = balance(book,nextDay(day,90),true);
    const pending = { Annual: 0, Personal: 0 };
    for (const e of book.entries) if (e.state === "pending" && (e.kind === "Annual" || e.kind === "Personal"))
      pending[e.kind] += totalHours(e.days);
    return { id, terms: book.terms, current, latest, balance: currentBalance, projected, pending,
      credit:hr ? serviceCredit(book,day,id) : null,
      adjustments: book.adjustments, letters: letters(domainId,id),
      statements: statements(domainId,id).map(s => hr ? s : { ...s, batchId:null, batchRef:null, reversed:0 }),
      entries: id === user.id ? book.entries : [] };
  };
  const me = profile(user.id);
  const reports = user.role === "manager" ? people.filter(p => p.managerId === user.id && p.id !== user.id) : [];
  const team = reports.map(person => {
    const book = ledger(domainId,person.id,all);
    const summary = { worked: 0, away: 0, pending: 0, unreported: 0 };
    const week = Array.from({length: 7}, (_,i) => {
      const date = nextDay(day,i);
      if (!book.terms.some(t => t.effective <= date)) return "—";
      const { hours, holiday } = conditions(book,date);
      const entry = book.entries.find(e => e.days[date] && ["pending","approved"].includes(e.state));
      if (entry) summary[entry.state === "pending" ? "pending" : isWork(entry.kind) ? "worked" : "away"] += entry.days[date];
      if (!entry && !holiday && date < today) summary.unreported += hours;
      if (entry) return (entry.state === "pending" ? "Pending · " : "") +
        (isWork(entry.kind) ? entry.kind : "Away") + " " + entry.days[date] + "h";
      return holiday ?? (hours ? `Rostered ${hours}h` : "Off");
    });
    return { id: person.id, name: person.name, week, summary, entries: book.entries.filter(e => e.managerId === user.id) };
  });
  const selectedId = people.find(p => p.id === selected)?.id ?? people[0]?.id;
  const admin = hr ? { owner, people, person: selectedId && selectedId !== user.id ? profile(selectedId) : me,
    balances: people.map(p => ({ id:p.id, name:p.name, managerId:p.managerId, balance:balance(ledger(domainId,p.id,all),day) })),
    payrollInstalled: !!db().prepare("SELECT 1 FROM module_tools WHERE domain_id=? AND tool_id='payroll-handoff'").get(domainId),
    policies: all.map(p => ({ ...p, impact: p.state === "pending" ? impact(domainId,p,all) : null })) } : null;
  const calendar = all.filter(p => p.state === "approved").map(p => ({
    id: p.id, region: p.region, effective: p.effective,
    holidays: p.rules.holidays.filter(h => me.terms.find(t => t.effective <= h.day)?.region === p.region &&
      all.find(v => v.state === "approved" && v.region === p.region && v.effective <= h.day)?.id === p.id)
      .sort((a,b) => a.day.localeCompare(b.day)),
  })).filter(p => p.holidays.length);
  return { hris: true, domainId, name: domain.name, day, today, me, manager: managerFor(user,domainId)?.name, team, admin, calendar };
}

export function hrQueue(actor: Actor) {
  const user = accountById(actor.id);
  if (user?.role !== "manager") return [];
  const rows = db().prepare(`SELECT t.id,t.domain_id AS domainId,u.name,t.kind,t.start,t.submitted_at AS submitted
    FROM hr_time t JOIN users u ON u.id=t.user_id AND u.manager_id=t.manager_id
    JOIN module_tools m ON m.domain_id=t.domain_id AND m.tool_id='hris'
    WHERE t.manager_id=? AND t.state='pending' AND (u.role='function_owner' OR EXISTS
      (SELECT 1 FROM domain_memberships dm WHERE dm.domain_id=t.domain_id AND dm.user_id=u.id))`).all(user.id) as
    { id: number; domainId: string; name: string; kind: Entry["kind"]; start: string; submitted: string }[];
  return rows.filter(row => canReadDomain(user,row.domainId));
}

function propose(user: Actor, domainId: string, input: Extract<Command,{ operation: "propose" }>, all: Policy[]) {
  const { region, rules, effective } = input;
  const prior = all.find(p => p.region === region && p.state === "approved");
  if (input.base !== (prior?.id ?? null)) throw stale();
  if (prior && (effective < prior.effective || prior.rules.currency !== rules.currency))
    throw new WorkflowError("Keep the currency and use an effective date on or after the last version.");
  if (new Set(rules.holidays.map(h => h.day)).size !== rules.holidays.length)
    throw new WorkflowError("Enter each holiday date once.");
  const country = countryFor(region);
  const plan = rules.service;
  if (plan) {
    const template = serviceTemplate(region);
    if (!template || rules.annual !== 0 || rules.currency !== country?.currency)
      throw new WorkflowError("Use a supported service schedule with zero annual weeks and the local currency.");
    const {bands,...settings} = plan;
    const {bands:minimum,...required} = template;
    if (hash(settings)!==hash(required) || bands.length!==minimum.length ||
        bands.some((b,i)=>b.month!==minimum[i].month || b.days<minimum[i].days || (i>0 && b.days<bands[i-1].days)))
      throw new WorkflowError("Keep the service thresholds and enter non-decreasing days at or above each reference value.");
  }
  if (country && !prior && rules.currency !== country.currency)
    throw new WorkflowError(`Use ${country.currency} for ${country.name}.`);
  if (country && (rules.annual < country.minimumAnnual || rules.personal < country.minimumPersonal ||
      (!country.allowCap && rules.cap !== null)))
    throw new WorkflowError(`Use at least ${country.minimumAnnual} annual and ${country.minimumPersonal} personal weeks${country.allowCap ? "" : " with no rollover cap"}.`);
  const {lastInsertRowid:id} = db().prepare(`INSERT INTO hr_policies (domain_id,region,effective,base_id,proposed_by,proposed_at)
    VALUES (?,?,?,?,?,?)`).run(domainId,region,effective,input.base,user.id,now());
  db().prepare(`INSERT INTO hr_policy_rules (policy_id,currency,annual,personal,contribution,loading,holiday_rate,cap,source,published,evidence)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(id,rules.currency,rules.annual,rules.personal,rules.contribution,rules.loading,
      rules.holidayRate,rules.cap,rules.source,rules.published,rules.evidence);
  const holiday = db().prepare("INSERT INTO hr_policy_holidays (policy_id,day,name) VALUES (?,?,?)");
  for (const {day,name} of rules.holidays) holiday.run(id,day,name);
  if (plan) {
    db().prepare(`INSERT INTO hr_service_plans (policy_id,method,qualifying_months,attendance,weekly_days,weekly_hours)
      VALUES (?,?,?,?,?,?)`).run(id,plan.method,plan.qualifyingMonths,plan.attendance,plan.weeklyDays,plan.weeklyHours);
    const band = db().prepare("INSERT INTO hr_service_bands (policy_id,month,days) VALUES (?,?,?)");
    for (const {month,days} of plan.bands) band.run(id,month,days);
  }
}

function manageTime(user: Actor, domainId: string, input: Extract<Command,{ operation: "review" | "cancel" | "correct" }>, all: Policy[]) {
  const target = db().prepare("SELECT user_id FROM hr_time WHERE domain_id=? AND id=?").get(domainId,input.id);
  const employee = target && accountById(String(target.user_id));
  if (!employee || !canReadDomain(employee,domainId)) throw denied();
  const book = ledger(domainId,employee.id,all);
  const item = book.entries.find(e => e.id === input.id)!;
  if (input.operation === "cancel") {
    if (employee.id !== user.id) throw denied();
    if (item.state !== input.state) throw stale();
    if (item.state === "approved" && item.start <= workDate()) throw new WorkflowError("Only future approved entries can be cancelled.");
    unlocked(domainId,user.id,item.start,item.end);
    db().prepare("UPDATE hr_time SET state='cancelled',cancelled_at=? WHERE id=?").run(now(),item.id);
  } else {
    if (item.managerId !== user.id || managerFor(employee,domainId)?.id !== user.id) throw denied();
    if (item.state !== (input.operation === "correct" ? "approved" : "pending")) throw stale();
    unlocked(domainId,employee.id,item.start,item.end);
    if (input.operation === "correct") {
      db().prepare("INSERT INTO hr_corrections (entry_id,reason,recorded_by) VALUES (?,?,?)").run(item.id,input.reason,user.id);
      db().prepare("UPDATE hr_time SET state='cancelled',cancelled_at=? WHERE id=?").run(now(),item.id);
      return;
    }
    if (input.approve) ensureCovered(book,workDate());
    db().prepare("UPDATE hr_time SET state=?,decision=?,decided_at=? WHERE id=?")
      .run(input.approve ? "approved" : "declined",input.note,now(),item.id);
  }
}

export function previewPay(actor: Actor, domainId: string, raw: unknown) {
  hrAccess(actor,domainId,true);
  const parsed = period.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the employee, dates and deductions.");
  const { userId, start, end, deductions } = parsed.data;
  const employee = accountById(userId);
  if (!employee || !canReadDomain(employee,domainId)) throw denied();
  unlocked(domainId,userId,start,end);
  const result = calculatePay(ledger(domainId,userId,policies(domainId)),start,end,deductions);
  return { ...result, fingerprint: hash([userId,result]) };
}

export function changeHR(actor: Actor, domainId: string, raw: unknown) {
  const parsed = hrCommand.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check dates, amounts and required fields.");
  const input = parsed.data;
  return transaction(() => {
    const { user, owner } = hrAccess(actor,domainId,!["submit","review","cancel","correct"].includes(input.operation));
    const all = policies(domainId);
    if (input.operation === "propose") return propose(user,domainId,input,all);
    if (input.operation === "decide") {
      if (!owner) throw denied();
      const policy = all.find(p => p.id === input.id);
      if (!policy) throw denied();
      if (policy.state !== "pending") throw stale();
      if (input.approve) {
        const review = impact(domainId,policy,all);
        if (review.blocker) throw new WorkflowError(review.blocker);
        if (input.impact !== review.fingerprint) throw stale();
      }
      db().prepare("UPDATE hr_policies SET state=?,reviewed_by=?,reviewed_at=? WHERE id=?")
        .run(input.approve ? "approved" : "declined",user.id,now(),policy.id);
      return;
    }
    if (input.operation === "review" || input.operation === "cancel" || input.operation === "correct") return manageTime(user,domainId,input,all);
    if (input.operation === "handoff") {
      const row = db().prepare("SELECT user_id FROM hr_statements WHERE id=? AND domain_id=?").get(input.id,domainId);
      const payee = row && accountById(String(row.user_id));
      if (!payee || !canReadDomain(payee,domainId)) throw denied();
      const statement = statements(domainId,payee.id).find(s => s.id === input.id)!;
      if (statement.batchId && !statement.reversed) throw denied();
      if ((statement.batchId ?? undefined) !== input.replacement) throw stale();
      const book=ledger(domainId,payee.id,all);
      const {terms,policy}=conditions(book,statement.start);
      const country=terms.region.slice(0,2);
      if (book.terms.some(t=>t.effective>statement.start && t.effective<=statement.end && !t.region.startsWith(country+"-")))
        throw new WorkflowError("This statement spans countries. Reconcile the split in your external payroll system.");
      const opening=balance(book,nextDay(statement.start,-1))?.liability ??
        moneyRound(terms.annual*terms.rate*(100+policy.rules.loading),statement.currency);
      const closing=balance(book,statement.end)!.liability;
      const count=Number(db().prepare("SELECT COUNT(*) AS n FROM payroll_sources WHERE statement_id=?").get(statement.id)!.n);
      const sourceRef="HRIS-"+statement.id+(count ? "-R"+count : "");
      if (db().prepare("SELECT 1 FROM payroll_batches WHERE payroll_id=? AND source_ref=?").get(domainId,sourceRef))
        throw new WorkflowError("This run reference is already in use. Review the existing Payroll batch.");
      const batchId = createPayrollBatch(user,domainId,{ payees: "1", amount: (statement.net / 100).toFixed(2),
        sourceRef, payDate: statement.payDate });
      db().prepare(`INSERT INTO payroll_sources (batch_id,statement_id,country,currency,period_end,leave_open,leave_close)
        VALUES (?,?,?,?,?,?,?)`).run(batchId,statement.id,country,statement.currency,statement.end,opening,closing);
      db().prepare("UPDATE hr_statements SET batch_id=? WHERE id=?").run(batchId,input.id);
      return;
    }
    if (input.operation === "issue") {
      const { userId, start, end, deductions } = input;
      const pay = previewPay(user,domainId,{ userId,start,end,deductions });
      if (pay.fingerprint !== input.fingerprint) throw stale();
      if (input.payDate < end) throw new WorkflowError("Choose a pay date on or after the period end.");
      db().prepare(`INSERT INTO hr_statements (domain_id,user_id,start,end,pay_date,statement,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?)`).run(domainId,userId,start,end,input.payDate,JSON.stringify(pay),user.id,now());
      return;
    }
    const employee = input.operation === "submit" ? user : accountById(input.userId);
    if (!employee || !canReadDomain(employee,domainId)) throw denied();
    const book = ledger(domainId,employee.id,all);
    if (input.operation === "terms") {
      const prior = book.terms[0];
      if (input.base !== (prior?.id ?? null)) throw stale();
      if (prior && (input.effective <= prior.effective || input.terms.annual || input.terms.personal))
        throw new WorkflowError("Choose a later effective date. Use adjustments to change opening balances.");
      const policy = all.find(p => p.region === input.region && p.state === "approved" && p.effective <= input.effective);
      if (!policy) throw new WorkflowError("Approve country rules covering this employment date first.");
      if (prior && policy.rules.currency !== conditions(book,input.effective).policy.rules.currency)
        throw new WorkflowError("A currency change requires a separate employment record.");
      if (book.entries.some(e => e.end >= input.effective && ["pending","approved"].includes(e.state)))
        throw new WorkflowError("Resolve later bookings first or choose a later start date.");
      unlocked(domainId,employee.id,input.effective,"2200-12-31");
      checkGrantHistory(book,input.effective,"2200-12-31");
      db().prepare(`INSERT INTO hr_terms (domain_id,user_id,region,effective,terms,created_by,created_at)
        VALUES (?,?,?,?,?,?,?)`).run(domainId,employee.id,input.region,input.effective,JSON.stringify(input.terms),user.id,now());
      return;
    }
    if (!book.terms.length) throw new WorkflowError("Ask HR to add employment terms first.");
    if (input.operation === "grant") {
      const old = db().prepare(`SELECT a.user_id,a.domain_id,a.created_by,g.fingerprint,g.as_of
        FROM hr_adjustments a LEFT JOIN hr_service_grants g ON g.adjustment_id=a.id WHERE a.request_key=?`).get(input.requestKey);
      if (old) {
        if (old.user_id!==employee.id || old.domain_id!==domainId || old.created_by!==user.id ||
            old.fingerprint!==input.fingerprint || old.as_of!==input.asOf) throw stale();
        return;
      }
      if (input.asOf>workDate()) throw new WorkflowError("Choose a balance date through today.");
      const credit = serviceCredit(book,input.asOf,employee.id);
      if (!credit || credit.blocker!==null || credit.fingerprint!==input.fingerprint) throw stale();
      unlocked(domainId,employee.id,credit.effective,"2200-12-31");
      const reason = `${credit.region} annual leave · service period from ${credit.cycle} · ${credit.days} days through ${input.asOf} · rules v${credit.policyId}`;
      const adjustment = db().prepare(`INSERT INTO hr_adjustments (domain_id,user_id,effective,kind,hours,reason,created_by,created_at,request_key)
        VALUES (?,?,?,'Annual',?,?,?,?,?)`).run(domainId,employee.id,credit.effective,credit.due,reason,user.id,now(),input.requestKey);
      db().prepare(`INSERT INTO hr_service_grants (adjustment_id,policy_id,terms_id,cycle,as_of,fingerprint)
        VALUES (?,?,?,?,?,?)`).run(adjustment.lastInsertRowid,credit.policyId,credit.termsId,credit.cycle,input.asOf,credit.fingerprint);
      return;
    }
    if (input.operation === "letter") {
      const old = db().prepare("SELECT * FROM hr_documents WHERE request_key=?").get(input.requestKey);
      if (old) {
        if (old.user_id !== employee.id || old.domain_id !== domainId || old.created_by !== user.id ||
            old.title !== input.title || old.body !== input.body) throw stale();
        return;
      }
      db().prepare(`INSERT INTO hr_documents (domain_id,user_id,title,body,created_by,created_at,request_key)
        VALUES (?,?,?,?,?,?,?)`).run(domainId,employee.id,input.title,input.body,user.id,now(),input.requestKey);
      return;
    }
    if (input.operation === "adjust") {
      const old = db().prepare("SELECT * FROM hr_adjustments WHERE request_key=?").get(input.requestKey);
      if (old) {
        if (old.user_id !== employee.id || old.domain_id !== domainId || old.created_by !== user.id || old.hours !== input.hours ||
          old.effective !== input.effective || old.reason !== input.reason || old.kind !== input.kind) throw stale();
        return;
      }
      conditions(book,input.effective);
      if (input.effective > workDate()) throw new WorkflowError("Record adjustments through today only.");
      unlocked(domainId,employee.id,input.effective,"2200-12-31");
      db().prepare(`INSERT INTO hr_adjustments (domain_id,user_id,effective,kind,hours,reason,created_by,created_at,request_key)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(domainId,employee.id,input.effective,input.kind,input.hours,input.reason,user.id,now(),input.requestKey);
      ensureCovered(ledger(domainId,employee.id,all),workDate());
      return;
    }
    if (isWork(input.kind) !== (input.hours > 0)) throw new WorkflowError("Enter hours only for worked time.");
    const old = db().prepare("SELECT * FROM hr_time WHERE request_key=?").get(input.requestKey);
    if (old) {
      if (old.user_id !== user.id || old.domain_id !== domainId || old.kind !== input.kind || old.start !== input.start ||
        old.end !== input.end || (input.hours && JSON.parse(String(old.days))[input.start] !== input.hours)) throw stale();
      return;
    }
    const manager = managerFor(user,domainId);
    if (!manager) throw new WorkflowError("Ask HR to assign your reporting manager and add both accounts to this department.");
    if (isWork(input.kind) && input.start > workDate()) throw new WorkflowError("Record worked hours through today only.");
    const days = timeDays(book,input.kind,input.start,input.end,input.hours);
    unlocked(domainId,user.id,input.start,input.end);
    if (book.entries.some(e => ["pending","approved"].includes(e.state) && Object.keys(days).some(d => e.days[d])))
      throw new WorkflowError("These dates overlap an existing entry. Check your requests first.");
    db().prepare(`INSERT INTO hr_time (domain_id,user_id,manager_id,request_key,kind,start,end,days,submitted_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(domainId,user.id,manager.id,input.requestKey,input.kind,input.start,input.end,JSON.stringify(days),now());
    ensureCovered(ledger(domainId,user.id,all),workDate());
  });
}
