import Link from "next/link";
import { formatLedgerAmount as money } from "@/lib/finance-ledger-types";
import type { DashboardLayout } from "@/lib/finance-dashboard-fields";
import type { ReportRow } from "@/lib/finance-report-fields";
import type { FinancialReport } from "@/lib/finance-reports";

function varianceLabel(variance:number|null, budget:number|null) {
  if (variance===null) return "Comparison unavailable";
  if (!variance) return "On budget";
  const direction = variance>0 ? "over budget" : "under budget";
  return budget && budget>0 ? (100*Math.abs(variance)/budget).toFixed(1)+"% "+direction :
    variance>0 ? "Over budget" : "Under budget";
}

export function FinanceDashboard({trend:all,href,layout,rows,postings,preview}:{
  layout:DashboardLayout; rows:ReportRow[]; postings:(account:string,center?:string)=>string; preview:boolean;
  trend: NonNullable<FinancialReport["trend"]>; href:(month:string)=>string;
}) {
  const trend = all.slice(-Number(layout.months));
  const current = trend.at(-1)!;
  const [actual,budget,variance] = current.values;
  const points = trend.flatMap(month=>month.values.slice(0,2).map(value=>value ?? 0));
  const min = Math.min(0,...points);
  const range = Math.max(0,...points)-min || 1;
  const zero = -min/range*100;
  const date = (period:string) => new Date(period+"-01T00:00:00Z").toLocaleDateString("en-AU",{
    month:"short",year:"numeric",timeZone:"UTC",
  });
  return <section className="finance-dashboard" aria-label="Expense overview">
    {!current.missing.length && current.unbudgeted>0 && <p role="status" className="notice">
      {current.unbudgeted===1 ? "One expense line has" : current.unbudgeted+" expense lines have"} no matching budget.
      Variance is blank for affected totals.
    </p>}
    {!current.posted && budget!==null && <p role="status" className="notice">No ledger postings for this month. Actuals and variance are unavailable.</p>}
    {layout.blocks.map(block=>{
      if (block==="summary") return <dl key={block} className="dashboard-figures">
      <div><dt>Actual expenses</dt><dd>{money(actual)}</dd><small>{date(current.period)} · {current.signed ? "Signed off" : "Open month"}</small></div>
      <div><dt>Approved budget</dt><dd>{money(budget)}</dd><small>{budget===null ? "Unavailable" :
        current.signed ? "Recorded at sign-off" : "Latest approved plan"}</small></div>
      <div data-direction={variance===null || !variance ? undefined : variance>0 ? "over" : "under"}>
        <dt>Variance</dt><dd>{money(variance)}</dd><small>{varianceLabel(variance,budget)}</small>
      </div>
    </dl>;
      if (block==="drivers") {
        const drivers = rows.filter(row=>row.account && row.center && row.values[2])
          .sort((a,b)=>Math.abs(b.values[2]!)-Math.abs(a.values[2]!)).slice(0,5);
        return <div key={block} className="dashboard-drivers">
          <h4>Largest variances</h4>
          {drivers.length===0 && <p className="field-hint">No non-zero variances with matching budgets for this selection.</p>}
          {drivers.map(row=>{
            const amount = row.values[2]!;
            const name = row.dimensionLabel ?? row.label;
            return <div key={JSON.stringify([row.account,row.center])}>
              {preview ? <span>{name}</span> : <Link className="text-link" prefetch={false} href={postings(row.account!,row.center)}>{name}</Link>}
              <strong data-direction={amount>0 ? "over":"under"}>{money(Math.abs(amount))} {amount>0 ? "over" : "under"}</strong>
            </div>;
          })}
        </div>;
      }
      return <div key={block} className="dashboard-trend" data-view={layout.chart}>
    <h4>Monthly expenses</h4>
    <div className="dashboard-month dashboard-key">
      <span>Month</span><span aria-hidden="true" className="dashboard-scale"/>
      <span><i/>Actual</span><span><i/>Budget</span><span>Variance</span>
    </div>
    {trend.map(month=>{
      const [actual,budget,variance] = month.values;
      return <Link key={month.period} className="dashboard-month" aria-current={month===current ? "date" : undefined}
        prefetch={false} href={href(month.period)} aria-disabled={preview} onClick={e=>{if(preview)e.preventDefault();}}>
        <span>{date(month.period)}{month.signed && <small>Signed</small>}</span>
        <span className="dashboard-scale" aria-hidden="true">
          <b style={{left:zero+"%"}}/>
          {[actual,budget].map((value,i)=> value!==null && <i key={i} data-kind={i===0 ? "actual":"budget"}
            style={{left:zero+Math.min(0,value)/range*100+"%",width:Math.abs(value)/range*100+"%"}}/>)}
        </span>
        {month.missing.length ? <span className="dashboard-gap">Classification needed</span> :
          actual===null && budget===null ? <span className="dashboard-gap">No expense data</span> : <>
            <span>{money(actual)}</span><span>{money(budget)}</span>
            <span data-direction={variance===null || !variance ? undefined : variance>0 ? "over":"under"}>
              {variance!==null && variance>0 ? "+" : ""}{money(variance)}
            </span>
          </>}
      </Link>;
    })}
    {!preview && <p className="field-hint">Choose a month to review its expenses and the preceding {layout.months==="6" ? "five" : "two"} months.</p>}
      </div>;
    })}
  </section>;
}
