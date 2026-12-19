"use client";

import { RecordRow } from "@/components/record-row";
import Link from "next/link";
import { ExplainReportButton } from "./ai-sidebar";
import { initialDefinition, noConstraints } from "@/lib/report-fields";
import { DashboardEditor, type LayoutDraft } from "./finance-dashboard-editor";
import { FinanceDashboard } from "./finance-dashboard";
import { BookOpen, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { updateReportChart } from "../../app/finance/actions";
import { formatLedgerAmount as money } from "@/lib/finance-ledger-types";
import { activities, classes, reportNames, useBrowserPdf, type AccountRule, type CenterRule } from "@/lib/finance-report-fields";
import type { FinancialReport } from "@/lib/finance-reports";

type Props = { id: string; data: FinancialReport };
type Draft = Omit<AccountRule,"category"> & {category: AccountRule["category"] | ""};
const options = (items: Record<string,string>) => Object.entries(items).map(([key,text]) =>
  <option key={key} value={key}>{text}</option>);

function CenterTable({data, changes, onEdit, pending}: {
  data: FinancialReport; changes: Map<string,CenterRule>; onEdit: (row:CenterRule) => void; pending:boolean;
}) {
  const [filter,setFilter] = useState("");
  const [page,setPage] = useState(0);
  const limit = 40;
  const saved = new Map(data.centerRules.map(row => [row.center,row]));
  const codes = data.centers.filter(code => {
    const row = saved.get(code);
    return [code,row?.label,row?.division,row?.team].join(" ").toLowerCase().includes(filter.trim().toLowerCase());
  });
  const divisions = new Set([...data.centerRules,...changes.values()].map(row => row.division).filter(Boolean));
  return <details className="panel content-panel report-mapping">
    <summary>Cost centres · {data.centerRules.filter(row=>row.division).length} of {data.centers.length} assigned to a division</summary>
    <p>Group cost centres by division and optional team for Cost breakdown. Saving creates a version for all months. They leave employee reporting lines and access unchanged.</p>
    <div className="report-controls">
      <label>Find cost centre<input type="search" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}} /></label>
      {codes.length>limit && <div className="button-group">
        <button className="button button-secondary" type="button" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        <span>Page {page+1} of {Math.ceil(codes.length/limit)}</span>
        <button className="button button-secondary" type="button" disabled={(page+1)*limit>=codes.length} onClick={()=>setPage(page+1)}>Next</button>
      </div>}
    </div>
    <datalist id="report-divisions">{[...divisions].map(d=><option key={d} value={d}/>)}</datalist>
    <div className="case-table-scroll" role="region" aria-label="Cost centre hierarchy" tabIndex={0}>
      <table className="case-table report-editor">
        <thead><tr><th>Code</th><th>Cost centre name</th><th>Division</th><th>Team</th></tr></thead>
        <tbody>{codes.slice(page*limit,(page+1)*limit).map(center=>{
          const row = changes.get(center) ?? saved.get(center) ?? {center,label:"",division:"",team:""};
          const field = (key: "label"|"division"|"team", name:string) => <td><input
            aria-label={name+" "+center} maxLength={80} value={row[key]} disabled={pending}
            list={key==="division" ? "report-divisions" : undefined}
            onChange={e=>onEdit({...row,[key]:e.target.value})} /></td>;
          return <tr key={center}><th scope="row">{center}</th>
            {field("label","Cost centre name")}{field("division","Division")}{field("team","Team")}</tr>;
        })}</tbody>
      </table>
    </div>
    {!codes.length && <p>No matching cost centres.</p>}
  </details>;
}

function AccountTable({ id, data }: Props) {
  const router = useRouter();
  const [changes,setChanges] = useState(new Map<string,Draft>());
  const [centers,setCenters] = useState(new Map<string,CenterRule>());
  const count = changes.size+centers.size;
  const [pending,save] = useTransition();
  const [error,setError] = useState("");
  const [filter,setFilter] = useState("");
  const [page,setPage] = useState(0);
  const missing = data.accounts.filter(a => !a.rule).length;
  const found = data.accounts.filter(a => (a.account+" "+(a.rule?.label ?? "")).toLowerCase().includes(filter.trim().toLowerCase()));
  const limit = 40;
  const groupNames = [...new Set(data.accounts.map(a => a.rule?.group).filter(Boolean))];
  return <form className="stack" onSubmit={event => {
      event.preventDefault();
      setError("");
      save(async () => {
        try {
          const result = await updateReportChart(id,{revision:data.latest,changes:[...changes.values()],centers:[...centers.values()]});
          if (result.error) setError(result.error);
          else {
            const url = new URL(window.location.href);
            url.searchParams.delete("chart");
            if (url.search === window.location.search) router.refresh();
            else router.replace(url.pathname+url.search);
          }
        } catch { setError("Could not save reporting settings. Try again."); }
      });
    }}>
    <details className="panel content-panel report-mapping">
      <summary>Reporting accounts · {data.accounts.length-missing} of {data.accounts.length} classified</summary>
      <p>Class determines the statement. Group and subgroup add subtotals. Set the cash flow activity on the account opposite the bank entry, such as wages payable. Leave it blank for accounts that never offset cash.</p>
      <p className="field-hint">Saving creates a version for all periods. Previous versions stay available. Ledger entries stay unchanged.</p>
      <div className="report-controls">
        <label>Find account<input type="search" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }} /></label>
        {found.length>limit && <div className="button-group">
          <button type="button" className="button button-secondary" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
          <span>Page {page+1} of {Math.ceil(found.length/limit)}</span>
          <button type="button" className="button button-secondary" disabled={(page+1)*limit>=found.length} onClick={()=>setPage(page+1)}>Next</button>
        </div>}
      </div>
      <datalist id="report-groups">{groupNames.map(name => <option key={name} value={name} />)}</datalist>
      <div className="case-table-scroll" role="region" aria-label="Account classifications" tabIndex={0}>
        <table className="case-table report-editor">
          <thead><tr><th>Account</th><th>Display name</th><th>Class</th><th>Group</th><th>Subgroup</th><th>Cash flow</th></tr></thead>
          <tbody>{found.slice(page*limit,(page+1)*limit).map(({account,rule}) => {
            const row: Draft = changes.get(account) ?? rule ?? {account,label:"",category:"",group:"",subgroup:"",activity:""};
            function edit(field: keyof Draft, value: string) {
              const next = new Map(changes);
              const edited = {...row,[field]:value};
              if (edited.category === "cash") edited.activity="";
              if (!rule && !edited.category && !edited.label && !edited.group && !edited.subgroup && !edited.activity) next.delete(account);
              else next.set(account,edited);
              setChanges(next);
            }
            return <tr key={account}><th scope="row">{account}</th>
              <td><input aria-label={"Display name "+account} maxLength={80} value={row.label} disabled={pending} onChange={e=>edit("label",e.target.value)} /></td>
              <td><select aria-label={"Class "+account} value={row.category} disabled={pending} onChange={e=>edit("category",e.target.value)}>
                <option value="">Unclassified</option>{options(classes)}</select></td>
              <td><input aria-label={"Group "+account} maxLength={80} list="report-groups" value={row.group} disabled={pending} onChange={e=>edit("group",e.target.value)} /></td>
              <td><input aria-label={"Subgroup "+account} maxLength={80} value={row.subgroup} disabled={pending} onChange={e=>edit("subgroup",e.target.value)} /></td>
              <td><select aria-label={"Cash flow "+account} disabled={pending || row.category==="cash"} value={row.activity} onChange={e=>edit("activity",e.target.value)}>
                <option value="">Unassigned</option>{options(activities)}</select></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {!found.length && <p>No matching accounts.</p>}
    </details>
    <CenterTable data={data} changes={centers} pending={pending} onEdit={row=>{
      const next = new Map(centers);
      next.set(row.center,row);
      setCenters(next);
    }}/>
    {!!count && <div className="button-group"><button className="button button-primary" disabled={pending}>Save classifications</button>
        <button className="button button-secondary" type="button" disabled={pending}
          onClick={()=>{setChanges(new Map());setCenters(new Map());setError("");}}>Discard changes ({count})</button></div>}
      {error && <p className="notice error" role="alert">{error}</p>}
  </form>;
}

function Filters({ data, context }: { data:FinancialReport; context:Record<string,string> }) {
  const [kind,setKind] = useState<string>(data.report);
  const names = new Map(data.centerRules.map(row=>[row.center,row.label]));
  return <form className="report-controls" aria-label="Report options">
    <input type="hidden" name="view" value="reports" />
    {Object.entries(context).map(([k,v]) => <input key={k} name={k} type="hidden" value={v} />)}
    <label>Report<select name="report" value={kind} onChange={e=>setKind(e.target.value)}>{options(reportNames)}</select></label>
    {kind!=="dashboard" && <label>From month<input name="start" type="month" required defaultValue={data.start} /></label>}
    <label>{kind==="dashboard" ? "Review month" : "Through month"}<input name="period" type="month" required defaultValue={data.period} /></label>
    {kind!=="cash" && kind!=="balance" && <label>Cost centre<select name="center" defaultValue={data.center}>
      <option value="">All cost centres</option>{data.centers.map(c=><option key={c} value={c}>{names.get(c) ? c+" · "+names.get(c) : c}</option>)}</select></label>}
    {data.versions.length>1 && <label>Account version<select name="chart" defaultValue={data.revision===data.latest ? "" : data.revision}>
      <option value="">Latest · v{data.latest}</option>
      {data.versions.slice(1).map(v => <option key={v.revision} value={v.revision}>v{v.revision} · {v.at.slice(0,10)}</option>)}
    </select></label>}
    {(kind==="costs" || kind==="dashboard") && data.breakdown && <input type="hidden" name="breakdown" value={data.breakdown} />}
    <button className="button button-primary">Run report</button>
  </form>;
}

function ReportValues({data:r,postings,preview}: {data:FinancialReport; preview:boolean; postings:(account:string,center?:string)=>string}) {
  const groups = new Set(r.rows.flatMap((row,i)=>row.kind==="group" && r.rows[i+1]?.depth>row.depth ? [i] : []));
  const [folded,setFolded] = useState(() => new Set(r.trend || (r.breakdown && r.rows.length>40) ?
    [...groups].filter(i=>r.rows[i].depth===1) : []));
  const max = r.rows.reduce((n,row)=>row.kind==="group" && !row.depth ? Math.max(n,Math.abs(row.values.at(-1) ?? 0)) : n,0);
  const hidden = new Set<number>();
  let hiddenBelow: number | undefined;
  for (const [i,row] of r.rows.entries()) {
    if (hiddenBelow !== undefined && row.depth>hiddenBelow) hidden.add(i);
    else hiddenBelow = folded.has(i) ? row.depth : undefined;
  }
  function toggle(index:number) {
    const next = new Set(folded);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setFolded(next);
  }
  return <>
    {!!groups.size && <div className="report-groups">
      <span>{r.breakdown==="organisation" ? "Division → Team → Cost centre → Account" :
        r.breakdown==="category" ? "Group → Subgroup → Account → Cost centre" : "Select a group to see its accounts."}</span>
      <button type="button" className="text-link" disabled={!folded.size} onClick={()=>setFolded(new Set())}>Expand all</button>
      <button type="button" className="text-link" disabled={folded.size===groups.size} onClick={()=>setFolded(new Set(groups))}>Collapse all</button>
    </div>}
    <div className="case-table-scroll" role="region" aria-label={r.title} tabIndex={0}>
      <table className="case-table report-values" data-costs={!!r.breakdown}>
        <thead><tr><th scope="col">{r.rowHeading}</th>{r.columns.map(name => <th scope="col" key={name}>{name}</th>)}</tr></thead>
        <tbody>{r.rows.map((row,i) => {
          const expandable = groups.has(i);
          return <RecordRow key={i} data-kind={row.kind} data-level={row.depth} hidden={hidden.has(i)}>
            <th scope="row" style={{paddingLeft:"calc(10px + "+row.depth+" * var(--report-indent))"}}>
              {expandable ? <button data-row-action type="button" className="report-toggle" aria-expanded={!folded.has(i)} onClick={()=>toggle(i)}>
                <ChevronRight size={16} aria-hidden="true"/>{row.label}
              </button> : row.account && !preview ?
                <Link data-row-action href={postings(row.account,row.center)} prefetch={false} className="text-link"
                  title={["View postings",row.account,row.center || r.center].filter(Boolean).join(" · ")}>{row.label}</Link> : row.label}
            </th>
            {row.values.map((value,j) => <td data-label={r.columns[j]} key={j}
              data-direction={r.trend && j===2 && value && row.kind!=="result" ? value>0 ? "over" : "under" : undefined}>
              {r.trend && j===2 && value!==null && value>0 ? "+" : ""}{money(value)}
              {r.breakdown && !r.trend && value!==null && !row.depth && expandable && j===2 && max>0 &&
                <span aria-hidden="true" className="report-bar"><i data-credit={value<0} style={{width:100*Math.abs(value)/max+"%"}}/></span>}
            </td>)}
          </RecordRow>;
        })}</tbody>
      </table>
    </div>
  </>;
}

export function FinancialReports({ id, data, context, aiAvailable }: Props & {context:Record<string,string>;aiAvailable:boolean}) {
  const [editing,setEditing] = useState<LayoutDraft|null>(null);
  const draft = data.domain.canManage ? editing : null;
  const layout = draft?.layout ?? data.page?.layout;
  const r = draft && data.previewRows && draft.layout.grouping!==data.breakdown ? {
    ...data, rows:data.previewRows, breakdown:draft.layout.grouping,
    rowHeading:draft.layout.grouping==="organisation" ? "Organisation / account" : "Category / cost centre",
  } : data;
  const centerLabel=r.centerRules.find(rule=>rule.center===r.center)?.label;
  const centerName=centerLabel ? r.center+" · "+centerLabel : r.center;
  const filters = new URLSearchParams({report:r.report,start:r.start,period:r.period,center:r.center,chart:String(r.revision)});
  if (r.breakdown) filters.set("breakdown",r.breakdown);
  const costHref = (breakdown:string,period=r.period) => {
    const query = new URLSearchParams({...context,...Object.fromEntries(filters),view:"reports",
      report:r.trend ? "dashboard" : "costs",breakdown,period,start:r.trend ? period : r.start});
    return "/finance/"+id+"?"+query+"#report-sheet";
  };
  const url = "/api/finance/"+id+"/reports?"+filters;
  const importQuery = new URLSearchParams({ ...context, view: "actuals", period: r.period });
  const latestQuery = new URLSearchParams({ ...context, view: "reports", report: r.report });
  const range = r.start === r.period ? r.period : r.start + " to " + r.period;
  const postings = (account:string,center=r.center) => {
    const query = new URLSearchParams({...context,period:r.period,view:"actuals",postings:"1",account});
    if (r.start !== r.period) query.set("start", r.start);
    if (center) query.set("costCenter",center);
    query.set("fromReport",filters.toString());
    return "/finance/"+id+"?"+query+"#finance-ledger-postings";
  };
  return <>
    {!draft && <Filters data={data} context={context} key={filters.toString()} />}
    <section className="panel content-panel report-sheet" id="report-sheet">
      {data.page && <DashboardEditor id={id} page={data.page} canManage={data.domain.canManage}
        aiAvailable={aiAvailable} draft={draft} setDraft={setEditing}/>}
      {draft && <p className="dashboard-preview" id="layout-preview" tabIndex={-1}>Preview · Unsaved layout · {r.period} · {r.center || "All cost centres"}</p>}
      <div className="report-heading">
        <div><h3>{layout?.title || r.title}</h3>{!draft && <p className="muted">{r.scope}</p>}</div>
        {!draft && !r.issues.length && <div className="button-group">
          {r.report==="dashboard" && r.latest===r.revision && <ExplainReportButton context={{label:"Expense dashboard",definition:{
            ...initialDefinition({key:"expenses/"+id,kind:"expenses"}),month:r.period,
            group:r.breakdown==="category" ? "category" : r.center ? "account" : "centre",display:"compare",
            constraints:{...noConstraints,picks:r.center ? [{field:"centre",values:[centerName]}] : []},
          }}}/>}
          <a className="button button-secondary" href={url+"&format=xlsx"} download>Excel</a>
          {useBrowserPdf(r.scope,r.rows) ?
            <button className="button button-secondary" onClick={()=>window.print()}>Print / save PDF</button> :
            <a className="button button-secondary" href={url+"&format=pdf"} download>PDF</a>}
        </div>}
      </div>
      {!r.centers.length ? <div className="report-empty" role="status">
        <BookOpen aria-hidden="true" />
        <h4>No ledger entries yet</h4>
        {r.domain.canManage ? <>
          <p>Import a balanced journal from CSV, TSV or Excel to see account balances here.</p>
          <Link className="button button-primary" href={`/finance/${id}?${importQuery}#finance-ledger-import`}>Import general ledger</Link>
        </> : <p>Ask a department admin to import a journal. Reports use this department’s posted ledger entries.</p>}
      </div> : !r.rows.length && (r.report === "trial" || r.report === "ledger") ?
        <div className="notice" role="status">No ledger entries through {r.period} for this selection.{" "}
          <Link className="text-link" href={`/finance/${id}?${latestQuery}`}>Show latest month and all cost centres</Link>
        </div> : r.issues.length>0 && <div className="notice" role="status">{r.issues.map((issue,i) => <p key={i}>{issue}</p>)}
        {r.revision!==r.latest ? <p>Choose the latest account version to review changes.</p> :
          r.domain.canManage ? <p>{r.accounts.length ? "Review Reporting accounts below or check the source postings." : "Import a journal in Budget vs actuals to begin."}</p> :
            <p>Ask a Finance administrator to review the ledger and reporting accounts.</p>}
      </div>}
      {r.trend && layout && (!!r.centers.length || draft) && <FinanceDashboard layout={layout} preview={!!draft} rows={r.rows} postings={postings} trend={r.trend} href={month=>costHref(r.breakdown!,month)}/>}
      {!!r.rows.length && <>
        {r.trend && <h4 className="dashboard-details">Expense detail</h4>}
        {!draft && r.breakdown && <nav aria-label="Cost breakdown views" className="report-pivot">
          <Link href={costHref("organisation")} aria-current={r.breakdown==="organisation" ? "page" : undefined}>By organisation</Link>
          <Link href={costHref("category")} aria-current={r.breakdown==="category" ? "page" : undefined}>By expense category</Link>
        </nav>}
        {r.report==="profit" && <Link className="text-link report-cost-link" href={costHref("organisation")}>Explore costs by organisation →</Link>}
        <ReportValues preview={!!draft} key={filters.toString()} data={r} postings={postings}/>
        <p className="field-hint">{r.note} <span>{draft ? "" : r.breakdown ? "Select a detail line to inspect its postings." :
          "Account links show movements for "+range+", excluding opening balances."}</span></p>
      </>}
      {draft && <a href="#dashboard-editor" className="text-link dashboard-return">Back to editor ↑</a>}
    </section>
    {!!r.accounts.length && <AccountTable id={id} data={r} key={r.latest} />}
  </>;
}
