"use client";

import { RecordRow } from "@/components/record-row";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, useTransition, type ReactNode } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import type { ReportResult, drillReport } from "@/lib/report-data";
import { fieldNames, type ReportDefinition } from "@/lib/report-fields";

const money=new Intl.NumberFormat("en-AU",{minimumFractionDigits:2,maximumFractionDigits:2});
type Display=ReportDefinition["display"];

function InteractiveChart({data,display,select,highlight}:{data:ReportResult;display:Display;highlight?:string;select:(index:number,metric:number)=>void}) {
  const host=useRef<HTMLDivElement>(null);
  const [failed,setFailed]=useState(false);
  const choose=useEffectEvent((i:number,metric:number)=>select(i,metric));
  useEffect(()=>{
    let cancelled=false;
    let cleanup:(()=>void)|undefined;
    import("./report-chart").then(({mountReportChart})=>{
      if (cancelled || !host.current) return;
      cleanup=mountReportChart(host.current,data,display,(i,metric)=>choose(i,metric),highlight);
    }).catch(()=>{if (!cancelled) setFailed(true);});
    return ()=>{cancelled=true;cleanup?.();};
  },[data,display,highlight]);
  if (failed) return <p role="status" className="field-hint">Chart unavailable. Select a group in the table below.</p>;
  const height=(display==="bars" || display==="dots") ? Math.min(8,Math.max(data.rows.length,2))*48+68 : "clamp(310px,29vw,425px)";
  return <div className="rb-chart" data-display={display} data-groups={data.rows.length} role="img" style={{height}}
    aria-label={fieldNames[display]+" with "+data.rows.length+" groups. Values and record links are in the table below."}>
    <div ref={host} className="rb-plot"/>
    {display==="donut" && <div className="rb-ring-total" aria-hidden="true">
      <strong>{data.totals[0]?.toLocaleString("en-AU",{notation:"compact"})}</strong>Records
    </div>}
  </div>;
}

export function ReportTable({data,display,drill,introduction,highlight}:{
  data:ReportResult;display:Display;
  highlight?:string;
  introduction?:(cite:(row:ReportResult["rows"][number],metric:number)=>void,loading:boolean)=>ReactNode;
  drill:(raw:{definition:ReportDefinition;group:string;offset:number})=>Promise<{error:string}|{result:ReturnType<typeof drillReport>}>}) {
  const {definition,rows,index,columns,totals}=data;
  const [details,setDetails]=useState<ReturnType<typeof drillReport>|null>(null);
  const [pending,start]=useTransition();
  const [error,setError]=useState("");
  const [limit,setLimit]=useState(20);
  const cash=definition.measure!=="count";
  const format=(value:number|null)=>value===null ? "—" : cash ? money.format(value/100) : value.toLocaleString("en-AU");
  const [detailIndex,setDetailIndex]=useState(index);
  const pairs=display==="scatter" ? rows.filter(row=>row.values[0]!==null && row.values[1]!==null).length : 0;
  const variance=totals[2];
  const percent=cash && variance!=null && totals[1]!==null && totals[1]>0
    ? new Intl.NumberFormat("en-AU",{style:"percent",maximumFractionDigits:1,signDisplay:"exceptZero"}).format(variance/totals[1]) : null;
  const comparison=display==="compare" || display==="combo" || display==="scatter";
  const focusRecord=useRef(false);
  const table=useRef<HTMLTableElement>(null);
  const breakdown=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    if (!details || !focusRecord.current) return;
    focusRecord.current=false;
    if (breakdown.current) breakdown.current.open=true;
    const button=table.current?.querySelector<HTMLButtonElement>("button[aria-expanded=true]");
    button?.focus({preventScroll:true});
    button?.scrollIntoView({block:"nearest"});
    table.current?.querySelector(".rb-details a")?.scrollIntoView({block:"nearest"});
  },[details]);
  function open(group:string,offset=0,chartMetric?:number) {
    if (pending) return;
    setError("");
    start(async()=>{
      try {
        const reply=await drill({definition,group,offset});
        if ("error" in reply) { setDetails(null);setError(reply.error);return; }
        focusRecord.current=chartMetric!==undefined;
        setDetailIndex(chartMetric ?? (details?.group===group ? detailIndex : index));
        setDetails(reply.result);
      } catch { setDetails(null);setError("Could not load records. Refresh and try again."); }
    });
  }
  function select(i:number,metric:number) {
    setLimit(n=>Math.max(n,i+1));
    open(rows[i].name,0,metric);
  }
  const intro=introduction?.((row,metric)=>select(rows.indexOf(row),metric),pending);
  if (!rows.length) return <>{intro}<div className="empty">No matching records. Check the source or adjust the filter.</div></>;
  const figures=<div className="rb-totals">{totals.map((value,i)=><div key={i} className={cash ? "rb-finance" : undefined}>
      <span>{cash ? columns[i] : "Total records"}</span><strong>{format(value)}</strong>
      {i===2 && percent && value!==null && <small className={value>0 ? "rb-over" : value<0 ? "rb-under" : ""}>{percent}</small>}
    </div>)}{!cash && <div><span>Groups</span><strong>{rows.length}</strong></div>}</div>;
  const collapsible=!!intro && display!=="table";
  const figuresTable=<>
    <div className="rb-breakdown">
      {!collapsible && <h3>Breakdown</h3>}
      <small role="status">{pending ? "Loading records…" : display==="table" ?
        "Select a row to see records" : "Select a chart item or row to see records"}</small>
    </div>
    <div className="rb-table-wrap"><table className="rb-table" ref={table} aria-label="Report figures">
      <thead><tr><th scope="col">{fieldNames[definition.group]}</th>
        {columns.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
      <tbody>{rows.slice(0,limit).map(row=><Group key={row.name} row={row}
        index={details?.group===row.name ? detailIndex : index} column={columns[detailIndex]} format={format}
        details={details?.group===row.name ? details : null} pending={pending} open={open} close={()=>setDetails(null)}/>)}</tbody>
    </table></div>
    {limit<rows.length && <button className="button button-secondary" onClick={()=>setLimit(limit+20)}>Show more groups</button>}
  </>;
  return <>
    {intro}
    {!intro && figures}
    {error && <p className="notice error" role="alert">{error}</p>}
    <h3 className="rb-chart-heading">{comparison ? "Actual vs budget" : fieldNames[definition.measure]} by {fieldNames[definition.group].toLowerCase()}</h3>
    {display==="scatter" && pairs>0 && <small className="muted">The dashed line marks budget. Points above it are over budget.</small>}
    {display==="scatter" && pairs<rows.length && <small className="muted">Only groups with both actuals and budgets appear as points ({pairs} of {rows.length}). All groups remain in the table.</small>}
    {display!=="table" && (display!=="scatter" || pairs>0) && (!comparison && rows.every(row=>row.values[index]===null)
      ? <p className="field-hint">No {fieldNames[definition.measure].toLowerCase()} values to plot for this selection.</p>
      : <InteractiveChart key={display} data={data} display={display} highlight={highlight} select={select}/>)}
    {collapsible ? <div className="aq-figures">
      {figures}
      <details className="aq-breakdown" ref={breakdown}>
        <summary>View breakdown</summary>
        {figuresTable}
      </details>
    </div> : <>{intro && figures}{figuresTable}</>}
  </>;
}

function Group({row,index,column,format,details,pending,open,close}:{
  row:ReportResult["rows"][number];index:number;column:string;format:(value:number|null)=>string;
  details:ReturnType<typeof drillReport>|null;pending:boolean;open:(name:string,offset?:number)=>void;close:()=>void;
}) {
  return <>
    <RecordRow><th scope="row"><button data-row-action aria-expanded={!!details} disabled={pending} onClick={()=>details ? close() : open(row.name)}>
      <ChevronRight aria-hidden="true" size={16}/><span>{row.name}</span></button></th>
      {row.values.map((amount,i)=><td key={i} className={i===index ? "rb-selected" : ""}>{format(amount)}</td>)}</RecordRow>
    {details && <tr><td colSpan={row.values.length+1}>
      <div className="rb-details">
        <div className="rb-sub"><strong>{details.total} {details.total===1 ? "record" : "records"}{column==="Count" ? "" : " · "+column}</strong>
          {details.offset>0 && <button className="button button-secondary" disabled={pending} onClick={()=>open(row.name,details.offset-25)}>Previous</button>}
          {details.offset+25<details.total && <button className="button button-secondary" disabled={pending} onClick={()=>open(row.name,details.offset+25)}>Next</button>}
        </div>
        {details.items.map(item=><Link key={item.href} href={item.href} prefetch={false}>
          <span><strong>{item.label}</strong><small>{item.detail}</small></span>
          {item.values.length>1 && <strong>{format(item.values[index])}</strong>}
          <ArrowUpRight size={15} aria-hidden="true"/>
        </Link>)}
      </div>
    </td></tr>}
  </>;
}
