import { z } from "zod";
import { dashboardLayout, defaultLayout, layoutUpdate } from "./finance-dashboard-fields";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { reportsInstalled, dashboardMonths } from "./finance";
import { activities, classes, reportNames, type AccountRule, type CenterRule, type ReportRow } from "./finance-report-fields";
import { canManageDomain, canReadDomain, WorkflowError } from "./workflow";

function keys<T extends Record<string,string>>(options: T) {
  return z.enum(Object.keys(options) as [keyof T & string, ...(keyof T & string)[]]);
}
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const reportQuery = z.strictObject({
  report: keys(reportNames), start: month, period: month,
  chart: z.string().regex(/^(0|[1-9]\d{0,8})$/).optional(), center: z.string().max(80).optional(),
  breakdown: z.enum(["organisation","category"]).optional(),
}).refine(q => q.start <= q.period && (q.report !== "dashboard" || q.start === q.period) &&
  (!q.breakdown || q.report === "costs" || q.report === "dashboard") &&
  !(q.center && (q.report === "balance" || q.report === "cash")));
const text = z.string().trim().max(80).regex(/^[^\u0000-\u001f]*$/);
const rule = z.strictObject({
  account: z.string().min(1).max(80), label: text, category: keys(classes),
  group: text, subgroup: text, activity: z.union([keys(activities), z.literal("")]),
}).refine(r => (!r.subgroup || !!r.group) && (r.category !== "cash" || !r.activity));
const centerRule = z.strictObject({
  center: z.string().min(1).max(80), label: text, division: text, team: text,
}).refine(r => !r.team || !!r.division);
export const chartUpdate = z.strictObject({
  revision: z.number().int().nonnegative(), changes: z.array(rule).max(1000),
  centers: z.array(centerRule).max(1000).default([]),
}).refine(r => r.changes.length + r.centers.length > 0 && r.changes.length + r.centers.length <= 1000);

function access(actor: Actor, id: string, manage = false) {
  const current = accountById(actor.id);
  const domain = z.uuid().safeParse(id).success && db().prepare(`SELECT d.name FROM domains d JOIN module_tools t
    ON t.domain_id=d.id WHERE d.id=? AND t.tool_id='finance-actuals'`).get(id);
  if (!current || !domain || !reportsInstalled(id) || !canReadDomain(current,id) || (manage && !canManageDomain(current,id)))
    throw new WorkflowError("This financial report is unavailable.", 404);
  return { name: String(domain.name), canManage: canManageDomain(current,id) };
}

function publishedLayout(id:string, canManage:boolean) {
  const versions = db().prepare(`SELECT revision, layout, published_at AS at FROM finance_dashboard_versions
    WHERE domain_id=? ORDER BY revision DESC LIMIT ?`).all(id,canManage ? 11 : 1).map(row=>({
      revision:Number(row.revision), at:String(row.at), layout:dashboardLayout.parse(JSON.parse(String(row.layout))),
    }));
  const current = versions[0] ?? {revision:0,layout:defaultLayout,at:null};
  return {...current, previous:versions.slice(1), refreshedAt:new Date().toISOString()};
}

export function checkDashboardEdit(actor:Actor, id:string, revision:number) {
  access(actor,id,true);
  if (publishedLayout(id,false).revision!==revision)
    throw new WorkflowError("The layout has changed. Cancel your draft and refresh to review the latest version.",409);
}

export function publishDashboard(actor:Actor, id:string, raw:unknown) {
  const parsed = layoutUpdate.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the title and choose each dashboard section at most once.",400);
  return transaction(()=>{
    const {revision,layout} = parsed.data;
    checkDashboardEdit(actor,id,revision);
    const at = new Date().toISOString();
    db().prepare(`INSERT INTO finance_dashboard_versions(domain_id,revision,layout,published_by,published_at)
      VALUES (?,?,?,?,?)`).run(id,revision+1,JSON.stringify(layout),actor.id,at);
    db().prepare(`INSERT INTO finance_events(domain_id,entity_kind,entity_id,action,actor_id,note,created_at)
      VALUES (?,'dashboard',?,'published',?,?,?)`).run(id,String(revision+1),actor.id,`Dashboard layout v${revision+1}`,at);
    return revision+1;
  });
}

function codes(id: string) {
  return db().prepare(`SELECT account FROM finance_ledger_entries WHERE domain_id=?
    UNION SELECT l.account FROM finance_lines l JOIN finance_versions v ON v.id=l.version_id
    WHERE v.domain_id=? AND v.kind='budget' AND v.status='approved' ORDER BY account`)
    .all(id,id).map(row => String(row.account));
}
function rules(id: string, revision: number) {
  const rows = db().prepare(`SELECT account,label,category,reporting_group AS "group",subgroup,activity
    FROM finance_report_accounts WHERE domain_id=? AND revision=? ORDER BY account`).all(id,revision) as AccountRule[];
  return new Map(rows.map(r => [r.account,{...r}]));
}

function centerCodes(id: string) {
  return db().prepare(`SELECT cost_center FROM finance_ledger_entries WHERE domain_id=?
    UNION SELECT l.cost_center FROM finance_lines l JOIN finance_versions v ON v.id=l.version_id
    WHERE v.domain_id=? AND v.kind='budget' AND v.status='approved' ORDER BY cost_center`)
    .all(id,id).map(r => String(r.cost_center));
}
function centerRules(id: string, revision: number) {
  const rows = db().prepare(`SELECT cost_center AS center,label,division,team FROM finance_report_centers
    WHERE domain_id=? AND revision=? ORDER BY cost_center`).all(id,revision) as CenterRule[];
  return new Map(rows.map(r => [r.center,{...r}]));
}

export function saveReportingAccounts(actor: Actor, id: string, raw: unknown) {
  const parsed = chartUpdate.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose a class for each edited account. Subgroups need a group and teams need a division. Save up to 1,000 changes at once.");
  return transaction(() => {
    access(actor,id,true);
    const {revision, changes, centers} = parsed.data;
    const latest = db().prepare("SELECT COALESCE(MAX(revision),0) AS n FROM finance_report_versions WHERE domain_id=?").get(id);
    if (latest?.n !== revision) throw new WorkflowError("Reporting settings changed. Reload the latest version before saving.",409);
    const known = new Set(codes(id));
    const chart = rules(id,revision);
    for (const r of changes) {
      if (!known.delete(r.account)) throw new WorkflowError("Select each ledger account once in this department.");
      chart.set(r.account,r);
    }
    const knownCenters = new Set(centerCodes(id));
    const hierarchy = centerRules(id,revision);
    for (const r of centers) {
      if (!knownCenters.delete(r.center)) throw new WorkflowError("Select each ledger cost centre once in this department.");
      if (r.division || r.label) hierarchy.set(r.center,r);
      else hierarchy.delete(r.center);
    }
    const at = new Date().toISOString(), next = revision+1;
    db().prepare("INSERT INTO finance_report_versions(domain_id,revision,created_by,created_at) VALUES (?,?,?,?)")
      .run(id,next,actor.id,at);
    const insert = db().prepare(`INSERT INTO finance_report_accounts
      (domain_id,revision,account,label,category,reporting_group,subgroup,activity) VALUES (?,?,?,?,?,?,?,?)`);
    for (const r of chart.values()) insert.run(id,next,r.account,r.label,r.category,r.group,r.subgroup,r.activity);
    const insertCenter = db().prepare(`INSERT INTO finance_report_centers
      (domain_id,revision,cost_center,label,division,team) VALUES (?,?,?,?,?,?)`);
    for (const r of hierarchy.values()) insertCenter.run(id,next,r.center,r.label,r.division,r.team);
    db().prepare(`INSERT INTO finance_events(domain_id,entity_kind,entity_id,action,actor_id,note,created_at)
      VALUES (?,'reporting accounts',?,'updated',?,?,?)`).run(id,String(next),actor.id,
        `Version ${next} · ${changes.length} accounts, ${centers.length} cost centres`,at);
    return next;
  });
}

type Balance = { account: string; opening: number; debit: number; credit: number; closing: number; rule?: AccountRule };
type Item = { rule: AccountRule; values: number[] };
function safe(value: number) {
  if (!Number.isSafeInteger(value)) throw new WorkflowError("These totals exceed the reporting limit. Use a smaller scope.");
  return value;
}
function sum(rows: number[][], width: number) {
  const result = Array<number>(width).fill(0);
  for (const row of rows) row.forEach((v,i) => { result[i] = safe(result[i]+v); });
  return result;
}
function label(r: AccountRule) { return r.label ? r.account+" · "+r.label : r.account; }

// A section contains optional groups and subgroups. Only leaf amounts enter the totals.
function section(rows: ReportRow[], name: string, items: Item[], width: number, depth = 0) {
  const totals = sum(items.map(i => i.values),width);
  rows.push({ label:name, values:totals, kind:"group", depth });
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const key = depth === 0 ? item.rule.group : depth === 1 ? item.rule.subgroup : "";
    if (!key) rows.push({ label:label(item.rule), account:item.rule.account, values:item.values, depth:depth+1, kind:"line" });
    else {
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key)!.push(item);
    }
  }
  for (const [key,children] of [...groups].sort(([a],[b]) => a.localeCompare(b)))
    section(rows,key,children,width,depth+1);
  return totals;
}

function balances(id: string, start: string, period: string, center: string, chart: Map<string,AccountRule>) {
  // Cast aggregate results to text so a value outside JS's exact integer range is rejected.
  const data = db().prepare(`SELECT account,
    CAST(SUM(CASE WHEN period < ? THEN debit_cents-credit_cents ELSE 0 END) AS TEXT) AS opening,
    CAST(SUM(CASE WHEN period >= ? THEN debit_cents ELSE 0 END) AS TEXT) AS debit,
    CAST(SUM(CASE WHEN period >= ? THEN credit_cents ELSE 0 END) AS TEXT) AS credit
    FROM finance_ledger_entries WHERE domain_id=? AND period<=? AND (?='' OR cost_center=?)
    GROUP BY account ORDER BY account`).all(start,start,start,id,period,center,center);
  return data.map(line => {
    const account = String(line.account), opening = safe(Number(line.opening));
    const debit = safe(Number(line.debit)), credit = safe(Number(line.credit));
    return { account, opening, debit, credit, closing:safe(opening + (debit-credit)), rule:chart.get(account) };
  });
}

// Aggregate once per account and centre. Both views use the same expense movements.
function costLines(id: string, start: string, period: string, center: string, chart: Map<string,AccountRule>) {
  const data = db().prepare(`SELECT account, cost_center AS center, CAST(SUM(debit_cents) AS TEXT) AS debit,
    CAST(SUM(credit_cents) AS TEXT) AS credit FROM finance_ledger_entries
    WHERE domain_id=? AND period BETWEEN ? AND ? AND (?='' OR cost_center=?)
    GROUP BY account, cost_center ORDER BY account, cost_center`).iterate(id,start,period,center,center);
  const lines: ExpenseLine[] = [];
  for (const entry of data) {
    const rule = chart.get(String(entry.account));
    if (rule?.category !== "expense") continue;
    const debit = safe(Number(entry.debit)), credit = safe(Number(entry.credit));
    lines.push({rule,center:String(entry.center),values:[debit,credit,safe(debit-credit)]});
  }
  return lines;
}

type ExpenseLine = { rule: AccountRule; center:string; values:ReportRow["values"] };

// A missing budget can never produce a favourable or unfavourable variance.
// Propagate that gap to subtotals while retaining the sum of recorded budget lines.
function expenseTotals(rows: ReportRow["values"][]) {
  return [0,1,2].map(i => {
    let total: number | null = null;
    for (const row of rows) {
      const value = row[i];
      if (value===null) {
        if (i===2) return null;
      } else total = safe((total ?? 0)+value);
    }
    return total;
  });
}

function expenseDashboard(actor: Actor, id: string, period: string, center: string, chart: Map<string,AccountRule>) {
  let details: ExpenseLine[] = [];
  const trend = dashboardMonths(actor,id,period,center).map(month=>{
    const key = (line:{account:string;costCenter:string})=>JSON.stringify([line.account,line.costCenter]);
    const actuals = new Map(month.actuals.map(line=>[key(line),safe(line.actual)]));
    const budgets = new Map(month.budgets.map(line=>[key(line),safe(line.amount)]));
    const dimensions = new Map([...month.actuals,...month.budgets].map(line=>[key(line),line]));
    const missing = new Set<string>();
    const lines: ExpenseLine[] = [];
    let unbudgeted = 0;
    for (const [k,line] of dimensions) {
      const rule = chart.get(line.account);
      if (!rule) { missing.add(line.account); continue; }
      if (rule.category!=="expense") continue;
      const actual = month.posted ? actuals.get(k) ?? 0 : null;
      const budget = budgets.get(k) ?? null;
      if (budget===null) unbudgeted++;
      const variance = actual===null || budget===null ? null : safe(actual-budget);
      lines.push({rule,center:line.costCenter,values:[actual,budget,variance]});
    }
    if (month.period===period && !missing.size) details = lines;
    const values = missing.size ? [null,null,null] : expenseTotals(lines.map(line=>line.values));
    return {period:month.period,signed:month.signed,posted:month.posted,unbudgeted,values,missing:[...missing]};
  });
  return {trend,details};
}

function costBreakdown(lines: ExpenseLine[], hierarchy: Map<string,CenterRule>, byCategory: boolean, sortColumn:number) {
  type Group = { label: string; children: Map<string,Group>; lines: ReportRow[]; values: ReportRow["values"] };
  const group = (label: string): Group => ({label,children:new Map(),lines:[],values:[0,0,0]});
  const root = group("Total expenses");
  for (const {rule,center:code,values} of lines) {
    const mapping = hierarchy.get(code);
    const name = mapping?.label ? code+" · "+mapping.label : code;
    let parent = root;
    function descend(key: string, title: string) {
      let child = parent.children.get(key);
      if (!child) {
        child = group(title);
        parent.children.set(key,child);
      }
      parent = child;
    }
    if (byCategory) {
      descend(rule.group,rule.group || "Ungrouped expenses");
      if (rule.subgroup) descend("subgroup:"+rule.subgroup,rule.subgroup);
      descend("account:"+rule.account,label(rule));
    } else {
      descend(mapping?.division || "",mapping?.division || "Unassigned division");
      if (mapping?.team) descend("team:"+mapping.team,mapping.team);
      descend("center:"+code,name);
    }
    parent.lines.push({label:byCategory ? name : label(rule),account:rule.account,center:code,
      dimensionLabel:label(rule)+" / "+name,
      kind:"line",depth:0,values});
  }
  function flatten(node: Group, depth: number): ReportRow[] {
    const children = [...node.children.values()];
    const parts = children.map(child => ({child,rows:flatten(child,depth+1)}));
    node.values = expenseTotals([...children.map(c => c.values),...node.lines.map(line => line.values)]);
    parts.sort((a,b) => (b.child.values[sortColumn] ?? 0)-(a.child.values[sortColumn] ?? 0) || a.child.label.localeCompare(b.child.label));
    const rows = [...parts.flatMap(p => p.rows), ...node.lines.map(line => ({...line,depth:depth+1}))];
    if (depth < 0) {
      if (rows.length) rows.push({label:node.label,depth:0,kind:"result",values:node.values});
    } else rows.unshift({label:node.label,depth,kind:"group",values:node.values});
    return rows;
  }
  return flatten(root,-1);
}

function cashFlow(id: string, start: string, end: string, accounts: Balance[], chart: Map<string,AccountRule>,
  rows: ReportRow[], issues: string[]) {
  const cash = accounts.filter(b => b.rule?.category === "cash");
  if (!cash.length) { issues.push("Classify a cash or bank account to report cash flow."); return; }
  const [opening,closing] = sum(cash.map(b => [b.opening,b.closing]),2);
  const amounts = new Map<string,number>();
  // Only journals involving cash contribute. Use the opposite sign of non-cash legs.
  // A payroll reversal combines accrual and settlement. Replay just the settlement
  // with opposite signs in the reversal month so expenses are never counted as cash.
  const entries = db().prepare(`WITH scoped AS (
      SELECT e.journal,e.period,e.account,e.debit_cents-e.credit_cents AS net,r.batch_id AS reversal
      FROM finance_ledger_entries e LEFT JOIN payroll_journals r ON r.import_id=e.import_id AND r.kind='reversal'
      WHERE e.domain_id=? AND e.period BETWEEN ? AND ?
    )
    SELECT journal,period,account,net FROM scoped WHERE reversal IS NULL
    UNION ALL
    SELECT r.journal,r.period,e.account,e.credit_cents-e.debit_cents AS net
    FROM (SELECT DISTINCT journal,period,reversal FROM scoped WHERE reversal IS NOT NULL) r
    JOIN payroll_journals p ON p.batch_id=r.reversal AND p.kind='payment'
    JOIN finance_ledger_entries e ON e.import_id=p.import_id AND e.domain_id=?
    ORDER BY period,journal`).iterate(id,start,end,id);
  let key = "", cashNet = 0, hasCash = false;
  const offsets = new Map<string,number>();
  const missing = new Set<string>();
  function flush() {
    if (!hasCash) return;
    const legs = [...offsets].filter(([,value]) => value);
    const types = new Set(legs.map(([code]) => chart.get(code)!.activity));
    if (types.size > 1 && legs.some(([,value]) => Math.sign(value) !== Math.sign(cashNet))) {
      issues.push(`Review mixed cash activities in ${key}. Split offsetting activities into separate journals at source.`);
      return;
    }
    for (const [code,value] of legs) {
      if (!chart.get(code)!.activity) missing.add(code);
      amounts.set(code,safe((amounts.get(code) ?? 0)+value));
    }
  }
  for (const e of entries) {
    const next = e.period+" · "+e.journal;
    if (key !== next) { flush(); key=next; cashNet=0; hasCash=false; offsets.clear(); }
    const account = String(e.account), net = safe(Number(e.net));
    if (chart.get(account)!.category === "cash") { hasCash=true; cashNet=safe(cashNet+net); }
    else offsets.set(account,safe((offsets.get(account) ?? 0)-net));
  }
  flush();
  if (missing.size) issues.push("Choose a cash flow activity for "+[...missing].join(", ")+".");
  if (issues.length) return;
  rows.push({label:"Opening cash",values:[opening],kind:"total",depth:0});
  let change = 0;
  for (const [activity,name] of Object.entries(activities)) {
    const items = accounts.filter(b => b.rule?.activity === activity && amounts.has(b.account))
      .map(b => ({rule:b.rule!,values:[amounts.get(b.account)!]}));
    if (activity === "exchange" && !items.length) continue;
    change = safe(change+section(rows,name,items,1)[0]);
  }
  rows.push({label:"Net change in cash",values:[change],kind:"total",depth:0},
    {label:"Closing cash",values:[closing],kind:"result",depth:0});
  if (safe(opening+change) !== closing) issues.push("Cash movements do not reconcile to the closing balance.");
}

export function financialReport(actor: Actor, id: string, raw: unknown) {
  const domain = access(actor,id);
  const parsed = reportQuery.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the report, month range and cost centre.",400);
  const {report,start,period,center=""} = parsed.data;
  const page = report==="dashboard" ? publishedLayout(id,domain.canManage) : undefined;
  const breakdown = report === "costs" || page ? parsed.data.breakdown ?? page?.layout.grouping ?? "organisation" : undefined;
  const versions = db().prepare(`SELECT revision,created_at AS at FROM finance_report_versions
    WHERE domain_id=? ORDER BY revision DESC`).all(id) as {revision:number; at:string}[];
  const latest = versions[0]?.revision ?? 0;
  const revision = parsed.data.chart === undefined ? latest : Number(parsed.data.chart);
  if (revision !== 0 && !versions.some(v => v.revision === revision)) throw new WorkflowError("Unknown account version.",404);
  const chart = rules(id,revision);
  const centers = report==="dashboard" ? centerCodes(id) :
    db().prepare("SELECT DISTINCT cost_center FROM finance_ledger_entries WHERE domain_id=? ORDER BY cost_center")
      .all(id).map(r=>String(r.cost_center));
  const hierarchy = centerRules(id,revision);
  const visibleCenters = new Set(centers);
  if (center && !visibleCenters.has(center)) throw new WorkflowError("Unknown cost centre.",400);
  const dashboard = report==="dashboard" ? expenseDashboard(actor,id,period,center,chart) : undefined;
  const previewRows = domain.canManage && dashboard ?
    costBreakdown(dashboard.details,hierarchy,breakdown!=="category",0) : undefined;
  const accounts = dashboard ? [] : balances(id,start,period,center,chart);
  const columns = {
    dashboard:["Actual","Budget","Variance"], trial:["Opening Dr","Opening Cr","Debits","Credits","Closing Dr","Closing Cr"],
    ledger:["Opening","Debits","Credits","Closing"],
    costs:["Debits","Credits","Net cost"], profit:["Amount"], balance:["Opening","Closing"], cash:["Amount"],
  }[report];
  const notes = {
    dashboard:"Expense variance is actual less budget. A dash means unavailable. Missing budget lines prevent a full variance. Signed months use the budget at close.",
    trial:"Dr and Cr show debit and credit balances. Movements include both sides of each posting.",
    ledger:"Opening and closing balances are debits less credits. Negative balances are credits.",
    costs:"Net cost is expense debits less credits for the selected months. Each subtotal includes its children.",
    profit:"Income and expenses show activity for the selected months. Net profit equals income less expenses.",
    balance:"Balances include earlier postings. Unclosed income less expenses is included in equity.",
    cash:"Cash receipts are positive. Payments are negative. Activities follow the non-cash accounts in each cash journal.",
  };
  const rows: ReportRow[] = [], issues: string[] = [];
  const missing = accounts.filter(a => !a.rule && ((report !== "profit" && report !== "costs") || a.debit || a.credit)).map(a => a.account);
  if (dashboard) {
    const selected = dashboard.trend.at(-1)!;
    if (selected.missing.length) issues.push("Classify accounts from postings and approved budgets before reviewing this month. "+selected.missing.join(", ")+".");
    else if (!dashboard.details.length) issues.push("No expense postings or approved expense budget lines for this month and cost centre.");
    else for (const row of costBreakdown(dashboard.details,hierarchy,breakdown==="category",0)) rows.push(row);
  } else if (!accounts.length) issues.push("No ledger postings through this period for the selected scope.");
  else if (report === "trial" || report === "ledger") {
    const amounts: number[][] = [];
    for (const b of accounts) {
      const split = (n:number) => [Math.max(0,n), Math.max(0,-n)];
      const values = report === "trial" ? [...split(b.opening),b.debit,b.credit,...split(b.closing)] :
        [b.opening,b.debit,b.credit,b.closing];
      amounts.push(values);
      rows.push({label:b.rule ? label(b.rule) : b.account, account:b.account, values, depth:0, kind:"line"});
    }
    const totals = sum(amounts,columns.length);
    rows.push({label:"Total",values:totals,depth:0,kind:"result"});
    if (!center && (report === "trial" ? [0,2,4].some(i => totals[i] !== totals[i+1]) :
      totals[0] || totals[1] !== totals[2] || totals[3])) issues.push("Ledger debits and credits do not balance.");
  } else if (missing.length) {
    issues.push("Classify the following accounts before using this statement. "+missing.join(", ")+".");
  } else if (report === "costs") {
    for (const row of costBreakdown(costLines(id,start,period,center,chart),hierarchy,breakdown==="category",2)) rows.push(row);
    if (!rows.length) issues.push("No expense postings in the selected months and cost centres.");
  } else if (report === "cash") {
    cashFlow(id,start,period,accounts,chart,rows,issues);
  } else {
    const grouped = (category: AccountRule["category"], sign: number) => {
      const items = accounts.filter(b => b.rule?.category === category && (report !== "profit" || b.debit || b.credit))
        .map(b => ({rule:b.rule!,values:report === "profit" ? [sign*(b.debit-b.credit)] : [sign*b.opening,sign*b.closing]}));
      return section(rows,classes[category],items,columns.length);
    };
    if (report === "profit") {
      const [income] = grouped("income",-1), [expenses] = grouped("expense",1);
      rows.push({label:"Net profit / (loss)",values:[safe(income-expenses)],kind:"result",depth:0});
    } else {
      const assets = sum([grouped("cash",1),grouped("asset",1)],2);
      rows.push({label:"Total assets",values:assets,kind:"total",depth:0});
      const liabilities = grouped("liability",-1), equity = grouped("equity",-1);
      const earnings = sum(accounts.filter(a => a.rule?.category === "income" || a.rule?.category === "expense")
        .map(a => [-a.opening,-a.closing]),2);
      const total = sum([liabilities,equity,earnings],2);
      rows.push({label:"Unclosed earnings",values:earnings,kind:"line",depth:0},
        {label:"Total equity",values:sum([equity,earnings],2),kind:"total",depth:0},
        {label:"Liabilities and equity",values:total,kind:"result",depth:0});
      if (total.some((v,i) => v !== assets[i])) issues.push("Assets do not reconcile to liabilities and equity.");
    }
  }
  const currency = db().prepare("SELECT currency FROM payroll_account_maps WHERE finance_id=? LIMIT 1").get(id)?.currency;
  const scope = [domain.name,start === period ? period : start+" to "+period,center || "All cost centres",
    currency || "Ledger currency", "Account version "+revision,
    page && (page.revision ? "Layout v"+page.revision : "Default layout"),
    breakdown && (breakdown === "category" ? "By expense category" : "By organisation")].filter(Boolean).join(" · ");
  return { domain, page, previewRows, report, title:page?.layout.title ?? reportNames[report], start, period, center, centers, scope, revision, latest, versions:versions.map(v=>({...v})),
    trend:dashboard?.trend, breakdown, centerRules:[...hierarchy.values()].filter(row=>visibleCenters.has(row.center)),
    rowHeading: breakdown === "organisation" ? "Organisation / account" : breakdown === "category" ? "Category / cost centre" : "Account / group",
    columns, rows, issues, note:notes[report]+(center && !breakdown ? " A single cost centre can have unmatched journal legs." : ""),
    accounts:domain.canManage && revision === latest ? codes(id).map(account => ({account,rule:chart.get(account)})) : [] };
}
export type FinancialReport = ReturnType<typeof financialReport>;

// Use the dashboard's account classification, missing values and signed budgets in custom reports.
export function reportExpenses(actor:Actor,id:string,month:string) {
  access(actor,id);
  const period = month || String(db().prepare("SELECT MAX(period) AS p FROM finance_ledger_entries WHERE domain_id=?")
    .get(id)?.p ?? new Date().toISOString().slice(0,7));
  const revision = Number(db().prepare("SELECT MAX(revision) AS n FROM finance_report_versions WHERE domain_id=?").get(id)?.n ?? 0);
  const hierarchy = centerRules(id,revision);
  const {details,trend} = expenseDashboard(actor,id,period,"",rules(id,revision));
  const selected = trend.at(-1)!;
  const lines = details.map(({rule,center,values})=>{
    const mapping=hierarchy.get(center);
    return { centerCode:center, account:label(rule), centre:mapping?.label ? center+" · "+mapping.label : center,
      division:mapping?.division || "Unassigned division", team:mapping?.team || "Unassigned team",
      category:rule.group || "Ungrouped expenses", values,
      href:"/finance/"+id+"?"+new URLSearchParams({period,view:"actuals",postings:"1",account:rule.account,costCenter:center})+"#finance-ledger-postings" };
  });
  return {period,lines,signed:selected.signed,missing:selected.missing.length,posted:selected.posted};
}
