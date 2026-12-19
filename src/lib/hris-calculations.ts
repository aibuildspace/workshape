import { createHash } from "node:crypto";
import { isPaidLeave, isWork, moneyRound, nextDay, round, type Kind, type Rules, type State, type Terms } from "./hris-fields";
import { WorkflowError } from "./workflow";

export type Version = { id: number; effective: string; region: string; author: string; created: string };
export type Policy = Version & { base: number | null; rules: Rules; state: Exclude<State, "cancelled">; reviewer: string | null; reviewed: string | null };
export type Contract = Version & Terms;
export type Adjustment = { id: number; effective: string; kind: "Annual" | "Personal"; hours: number; reason: string; author: string;
  serviceCycle?: string | null };
export type Entry = { id: number; userId: string; managerId: string; kind: Kind; start: string; end: string;
  days: Record<string, number>; state: State; submitted: string; decision: string | null; decided: string | null; cancelled: string | null; correction: string | null };
export type Ledger = { terms: Contract[]; policies: Policy[]; adjustments: Adjustment[]; entries: Entry[] };
export const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const totalHours = (days: Entry["days"]) => round(Object.values(days).reduce((sum, n) => sum + n, 0));
export function conditions(ledger: Ledger, day: string) {
  const terms = ledger.terms.find(t => t.effective <= day);
  const policy = terms && ledger.policies.find(p => p.state === "approved" && p.region === terms.region && p.effective <= day);
  if (!terms || !policy) throw new WorkflowError("Check the employment start date and approved country rules for this period.");
  const hours = terms.schedule[(new Date(day).getUTCDay() + 6) % 7];
  const holiday = policy.rules.holidays.find(h => h.day === day)?.name;
  return { terms, policy, hours, holiday };
}

export function timeDays(ledger: Ledger, kind: Kind, start: string, end: string, reported: number) {
  if (end < start || end > nextDay(start, 365)) throw new WorkflowError("Choose a period of up to 366 days in date order.");
  if (isWork(kind) && (start !== end || reported <= 0)) throw new WorkflowError("Enter hours for one work day.");
  if (!isWork(kind) && reported) throw new WorkflowError("Leave is recorded in full scheduled days.");
  const result: Entry["days"] = {};
  for (let day = start; day <= end; day = nextDay(day)) {
    const { terms, hours, holiday } = conditions(ledger, day);
    if (isPaidLeave(kind) && terms.type === "Casual") throw new WorkflowError("This casual profile has no paid leave allowance.");
    if (isWork(kind)) result[day] = reported;
    else if (hours && (!holiday || !isPaidLeave(kind))) {
      result[day] = hours;
    }
  }
  if (!Object.keys(result).length) throw new WorkflowError("No eligible hours on these dates. Check the schedule and holidays.");
  return result;
}

// Allocate each year's entitlement across ordinary rostered hours. Unpaid days earn zero.
function rosterHours(terms: Contract, start: string, days: number) {
  const weekday = (new Date(start).getUTCDay() + 6) % 7;
  let hours = Math.floor(days / 7) * terms.schedule.reduce((sum,h) => sum+h,0);
  for (let i = 0; i < days % 7; i++) hours += terms.schedule[(weekday+i)%7];
  return hours;
}
export function balance(ledger: Ledger, asOf: string, reserve = false) {
  const first = ledger.terms.at(-1);
  if (!first || first.effective > asOf) return null;
  let annual = first.annual, personal = first.personal;
  const movements = new Map<string, { annual: number; personal: number; unpaid: number }>();
  function on(day: string) {
    let m = movements.get(day);
    if (!m) { m = { annual: 0, personal: 0, unpaid: 0 }; movements.set(day, m); }
    return m;
  }
  for (const item of ledger.adjustments) on(item.effective)[item.kind === "Annual" ? "annual" : "personal"] += item.hours;
  for (const entry of ledger.entries) {
    if (entry.state !== "approved" && !(reserve && entry.state === "pending")) continue;
    for (const [day, hours] of Object.entries(entry.days)) {
      if (entry.kind === "Annual") on(day).annual -= hours;
      if (entry.kind === "Personal") on(day).personal -= hours;
      if (entry.kind === "Unpaid" || entry.kind === "Absent") on(day).unpaid += hours;
    }
  }
  let deficit = "";
  // Split at rate changes, year boundaries and actual transactions instead of replaying every day.
  const dates = new Set([first.effective, nextDay(asOf), ...movements.keys(), ...ledger.terms.map(t => t.effective),
    ...ledger.policies.filter(p => p.state === "approved").map(p => p.effective)]);
  for (let year = Number(first.effective.slice(0, 4)); year <= Number(asOf.slice(0, 4)); year++) dates.add(year + "-01-01");
  const boundaries = [...dates].filter(day => day >= first.effective && day <= nextDay(asOf)).sort();
  for (let i = 0; i < boundaries.length - 1; i++) {
    const day = boundaries[i], { terms, hours, policy: { rules } } = conditions(ledger, day);
    const weekly = terms.schedule.reduce((sum, n) => sum + n, 0);
    const m = movements.get(day);
    if (i && day.endsWith("-01-01") && rules.cap !== null) annual = Math.min(annual, rules.cap);
    const year = Number(day.slice(0, 4));
    const yearDays = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000;
    const elapsed = (Date.parse(boundaries[i + 1]) - Date.parse(day)) / 86400000;
    const factor = terms.type === "Casual" ? 0 : weekly / rosterHours(terms, year + "-01-01", yearDays);
    const earned = Math.max(0, hours - (m?.unpaid ?? 0)) * factor;
    annual += (m?.annual ?? 0) + earned * rules.annual;
    personal += (m?.personal ?? 0) + earned * rules.personal;
    if (!deficit && (annual < -0.000001 || personal < -0.000001)) deficit = day;
    const rest = (rosterHours(terms, day, elapsed) - hours) * factor;
    annual += rest * rules.annual;
    personal += rest * rules.personal;
  }
  const { terms, policy } = conditions(ledger, asOf);
  return { annual: round(annual), personal: round(personal), currency: policy.rules.currency,
    liability: moneyRound(annual * terms.rate * (100 + policy.rules.loading),policy.rules.currency), deficit };
}

export function ensureCovered(ledger: Ledger, asOf: string) {
  const through = ledger.entries.reduce((last, e) => ["pending","approved"].includes(e.state) && e.end > last ? e.end : last, asOf);
  const deficit = balance(ledger, through, true)?.deficit;
  if (deficit) throw new WorkflowError(`Insufficient leave on ${deficit}, including other bookings. Check the balance with HR.`);
}

// Anchor every anniversary to the original hire date. A missing day (e.g. 31 February)
// completes the month at its end, with the next period starting on the first.
function serviceDate(hire: string, months: number) {
  const [year, month, day] = hire.split("-").map(Number);
  const last = new Date(Date.UTC(year,month+months,0)).getUTCDate();
  return new Date(Date.UTC(year,month-1+months,Math.min(day,last+1))).toISOString().slice(0,10);
}

export function serviceCredit(book: Ledger, asOf: string, userId: string) {
  const first = book.terms.at(-1);
  if (!first || first.effective > asOf) return null;
  const {terms,policy} = conditions(book,asOf);
  const plan = policy.rules.service;
  if (!plan) return null;
  const hire = first.effective;
  const prorated = plan.method === "prorated";
  const hours = terms.schedule.filter(h=>h>0);
  const weekly = round(hours.reduce((sum,h)=>sum+h,0));
  if (terms.type === "Casual" || (prorated && terms.type !== "Full-time") || new Set(hours).size !== 1 ||
      (plan.weeklyDays !== null && plan.weeklyHours !== null && hours.length < plan.weeklyDays && weekly < plan.weeklyHours))
    return {blocker:"This schedule needs a separate entitlement check. Use Adjust leave for verified hours."};

  const through = prorated ? nextDay(asOf) : asOf;
  let months = (Number(through.slice(0,4))-Number(hire.slice(0,4)))*12 + Number(through.slice(5,7))-Number(hire.slice(5,7));
  if (serviceDate(hire,months)>through) months--;
  const firstDue = serviceDate(hire,plan.qualifyingMonths);
  if (months < plan.qualifyingMonths)
    return {blocker:`First service review on ${prorated ? nextDay(firstDue,-1) : firstDue}.`};
  // Singapore uses the year containing the selected day, even on the last day of month 12.
  let cycleMonth = plan.bands[0].month + 12 * Math.floor((months-plan.bands[0].month)/12);
  if (serviceDate(hire,cycleMonth)>asOf) cycleMonth-=12;
  const cycle = serviceDate(hire,cycleMonth);
  const band = plan.bands.findLast(b=>b.month<=cycleMonth)!;
  const completed = months-cycleMonth;
  const days = prorated ? Math.round(band.days*completed/12) : band.days;
  const effective = prorated ? asOf : cycle;
  if (policy.effective>cycle || terms.effective>cycle)
    return {blocker:"Terms or rules changed during this service period. Reconcile hours using Adjust leave."};
  if (prorated && book.entries.some(e=>["Unpaid","Absent"].includes(e.kind) &&
      ["pending","approved"].includes(e.state) && e.start<=asOf && e.end>=cycle))
    return {blocker:"Check unpaid or absent days against completed months. Use Adjust leave for verified hours."};
  const annual = book.adjustments.filter(a=>a.kind==="Annual");
  const credited = round(annual.filter(a=>a.serviceCycle===cycle).reduce((total,a)=>total+a.hours,0));
  const due = round(round(days*hours[0])-credited);
  if (due<=0) return {blocker:`No further hours due for the service period starting ${cycle} through ${asOf}. Already credited ${credited} h.`};
  if (annual.some(a=>!a.serviceCycle && a.effective>=cycle && a.effective<serviceDate(hire,cycleMonth+12)))
    return {blocker:"This service period has manual adjustments. Reconcile any remaining hours using Adjust leave."};
  const result = {hire,cycle,asOf,effective,days,annualDays:band.days,completed:prorated ? completed : null,
    daily:hours[0],credited,due,policyId:policy.id,termsId:terms.id,attendance:plan.attendance,region:terms.region};
  return {blocker:null,...result,fingerprint:hash([userId,result,annual.map(a=>a.id)])};
}

export function calculatePay(ledger: Ledger, start: string, end: string, deductions: number) {
  if (end < start || end > nextDay(start, 61)) throw new WorkflowError("Choose a pay period of 1–62 days.");
  const entries = ledger.entries.filter(e => e.start <= end && e.end >= start);
  if (entries.some(e => e.state === "pending")) throw new WorkflowError("Finish pending approvals in this period first.");
  const lines = [];
  let gross = 0, employer = 0, currency = "", country = "";
  let weightedCents = 0;
  for (let day = start; day <= end; day = nextDay(day)) {
    const { terms, policy, hours, holiday } = conditions(ledger, day);
    const r = policy.rules;
    if (currency && currency !== r.currency) throw new WorkflowError("Split pay periods at currency changes.");
    if (country && !terms.region.startsWith(country + "-")) throw new WorkflowError("Split pay periods at country changes.");
    country = terms.region.slice(0,2);
    currency = r.currency;
    const entry = entries.find(e => e.state === "approved" && e.days[day]);
    const worked = entry && isWork(entry.kind);
    const paidHoliday = holiday && !entry && terms.type !== "Casual";
    const reported = entry?.days[day] ?? 0;
    if (!paidHoliday && !entry && terms.type !== "Casual" && hours)
      throw new WorkflowError(`Check ${day}. Scheduled hours need an approved time or absence record.`);
    if (!entry && (!paidHoliday || !hours)) continue;
    const paid = paidHoliday ? hours : worked || (entry && isPaidLeave(entry.kind)) ? reported : 0;
    const multiplier = worked && holiday ? r.holidayRate : entry?.kind === "Annual" ? 1 + r.loading / 100 : 1;
    const cents = moneyRound(terms.rate * paid * multiplier * 100,currency);
    // Allocate the change in the rounded period total so daily fractions aren't lost.
    weightedCents += cents * r.contribution;
    const employerToDate = moneyRound(weightedCents / 100,currency);
    const contribution = employerToDate - employer;
    gross += cents;
    employer = employerToDate;
    lines.push({ day, scheduled: hours, worked: !!worked, category: paidHoliday ? holiday : entry?.kind, hours: paid, rate: terms.rate, multiplier,
      cents, contribution, policyId: policy.id, termsId: terms.id, entryId: entry?.id });
  }
  const withheld = Math.round(deductions * 100);
  if (withheld !== moneyRound(withheld,currency)) throw new WorkflowError(`Enter whole ${currency} deductions.`);
  const net = gross - withheld;
  if (net <= 0) throw new WorkflowError("The period needs positive earnings above the entered deductions.");
  const result = { start, end, gross, employer, currency, net, deductions: gross - net, lines };
  return { ...result, fingerprint: hash(result) };
}
