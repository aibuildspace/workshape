"use client";

import { type ReactNode, useRef, useState, useTransition } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { fieldNames, noConstraints, reportSources, type ReportDefinition, type ReportSource } from "@/lib/report-fields";
import type { ReportResult } from "@/lib/report-data";
import { preview } from "../../app/tools/report-builder/actions";

type PickFilter=ReportDefinition["constraints"]["picks"][number];
type Field=PickFilter["field"];

function ValuePicker({choice,selected,change,expanded}:{
  expanded:boolean;
  choice:ReportResult["choices"][number];selected:string[];change:(values:string[])=>void;
}) {
  const [search,setSearch]=useState("");
  const [open,setOpen]=useState(expanded);
  const name=fieldNames[choice.field];
  const values=open ? [...new Set([...choice.values,...selected])].filter(v=>v.toLowerCase().includes(search.trim().toLowerCase())) : [];
  return <details className="rb-choice" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{name}<span>{selected.length || "All"}</span></summary>
    {choice.values.length>7 && <input type="search" placeholder={"Find "+name.toLowerCase()} aria-label={"Search "+name}
      value={search} onChange={e=>setSearch(e.target.value)} />}
    <div className="rb-checks">
      {values.map(value=><label key={value}><input type="checkbox" checked={selected.includes(value)}
        disabled={selected.length>=50 && !selected.includes(value)}
        onChange={e=>change(e.target.checked ? [...selected,value] : selected.filter(v=>v!==value))}/>
        <span>{value}</span></label>)}
      {!values.length && <small>No matching values</small>}
      {selected.length>=50 && <small>Choose up to 50 values per field.</small>}
    </div>
    {!!selected.length && <button type="button" className="button button-text" onClick={()=>change([])}>Clear {name.toLowerCase()}</button>}
  </details>;
}

export function ReportFilters({data,source,editing,temporary,busy,onApply,reset,quickFilter,children}:{
  children:ReactNode;quickFilter:(next:ReportDefinition)=>void;
  data:ReportResult;source:ReportSource;editing:boolean;temporary:boolean;busy:boolean;
  onApply:(result:ReportResult)=>void;reset:()=>void;
}) {
  const def=data.definition;
  const dialog=useRef<HTMLDialogElement>(null);
  const [draft,setDraft]=useState(def);
  const [error,setError]=useState("");
  const [pending,start]=useTransition();
  const [session,setSession]=useState(0);
  const {kind}=source;
  const finance=kind==="expenses";
  const range=kind==="cases" || kind==="actions";
  const measure=fieldNames[def.measure];
  const {picks,from,through,minimum,maximum,limit}=def.constraints;
  const [expanded,setExpanded]=useState(false);
  const group=def.group;
  const chosen=picks.find(p=>p.field===group)?.values ?? [];
  const available=data.choices.find(c=>c.field===group)?.values ?? [];
  const choices=available.length>100 ? [] : [...new Set([...available,...chosen])];
  const summary=chosen.length>1 ? chosen.length+" selected" : chosen[0] ?? "All";
  function showFilters(focusGroup=false) {
    setDraft(def);setError("");setExpanded(focusGroup);setSession(n=>n+1);
    dialog.current?.showModal();
  }
  function change(patch:Partial<ReportDefinition["constraints"]>) {
    quickFilter({...def,constraints:{...def.constraints,...patch}});
  }
  function selectionLabel(p:PickFilter) {
    const names=p.field==="centre" ? p.values.map(v=>v.split(" · ")[0]) : p.values;
    return fieldNames[p.field]+" · "+(names.length>1 && names.join(", ").length>38 ? names.length+" selected" : names.join(", "));
  }
  const tags:{label:string;clear:Partial<ReportDefinition["constraints"]>}[]=picks.map(p=>({
    label:selectionLabel(p),
    clear:{picks:picks.filter(item=>item.field!==p.field)},
  }));
  if (from || through) tags.push({label:(kind==="cases" ? "Updated " : "Due ")+(from || "Any")+" – "+(through || "Any"),clear:{from:"",through:""}});
  if (minimum!==null) tags.push({label:measure+" ≥ "+minimum.toLocaleString("en-AU"),clear:{minimum:null}});
  if (maximum!==null) tags.push({label:measure+" ≤ "+maximum.toLocaleString("en-AU"),clear:{maximum:null}});
  if (limit!==null) tags.push({label:(def.sort==="highest" ? "Top " : def.sort==="lowest" ? "Bottom " : "First ")+limit,clear:{limit:null}});
  const count=tags.length+Number(def.filter!=="all");
  const constraints=draft.constraints;
  function adjust(change:Partial<typeof constraints>) {
    setDraft({...draft,constraints:{...constraints,...change}});
    setError("");
  }
  function pick(field:Field,values:string[]) {
    const next=constraints.picks.filter(item=>item.field!==field);
    if (values.length) next.push({field,values});
    adjust({picks:next});
  }
  function apply(next:ReportDefinition) {
    setError("");
    start(async()=>{
      try {
        const reply=await preview(next);
        if ("error" in reply) {setError(reply.error);return;}
        dialog.current?.close();
        onApply(reply.result);
      } catch {setError("Could not update the report. Try applying the filters again.");}
    });
  }
  return <>
    <fieldset className="rb-filter-bar" aria-label="Report controls" disabled={busy}>
      <div className="rb-filter-row">
        {children}
        <label>Filter<select value={def.filter} onChange={e=>quickFilter({...def,filter:e.target.value as ReportDefinition["filter"]})}>
          {reportSources[kind].filters.map(value=><option key={value} value={value}>{fieldNames[value]}</option>)}
        </select></label>
        <label>{fieldNames[group]}
          {available.length>100 ?
            <button className="rb-many" type="button" aria-haspopup="dialog" onClick={()=>showFilters(true)}>{summary}…</button> :
            <select value={chosen.length>1 ? "multiple" : chosen.length ? String(choices.indexOf(chosen[0])) : "all"}
              onChange={e=>{
                const value=e.target.value;
                if (value==="choose") return showFilters(true);
                const next=picks.filter(item=>item.field!==group);
                if (value!=="all") next.push({field:group,values:[choices[Number(value)]]});
                change({picks:next});
              }}>
              <option value="all">All</option>
              {chosen.length>1 && <option disabled value="multiple">{summary}</option>}
              {choices.map((option,i)=><option key={option} value={i}>{option}</option>)}
              <option value="choose">Choose several…</option>
            </select>}
        </label>
        {finance && <div className="rb-month"><span><label htmlFor="rb-month">Review month</label>{def.month ?
          <button type="button" onClick={()=>quickFilter({...def,month:""})}>Use latest</button> : <small>Latest</small>}</span>
          <input id="rb-month" type="month" value={def.month || data.period} onChange={e=>{
            if (e.target.validity.valid) quickFilter({...def,month:e.target.value});
          }}/>
        </div>}
        <button type="button" className="button button-secondary" aria-haspopup="dialog" onClick={()=>showFilters()}>
          <SlidersHorizontal size={15} aria-hidden="true"/>Filters{count ? " ("+count+")" : ""}
        </button>
      </div>
      {(tags.length>0 || temporary) && <div className="rb-tags">
        {tags.map(({label,clear})=><button type="button" className="rb-filter-tag" key={label}
          aria-label={"Remove "+label} onClick={()=>change(clear)}>{label}<X aria-hidden="true" size={13}/></button>)}
        {temporary && <button type="button" className="button button-text" onClick={reset}>Reset to saved</button>}
      </div>}
    </fieldset>
    <dialog ref={dialog} aria-label="Report filters" className="rb-filter-dialog" onCancel={e=>{if (pending) e.preventDefault();}}>
      <form onSubmit={e=>{e.preventDefault();apply(draft);}}>
        <header className="rb-top"><h2>Report filters</h2>
          <button type="button" className="button button-text" aria-label="Close filters" disabled={pending}
            onClick={()=>dialog.current?.close()}><X aria-hidden="true" size={18}/></button>
        </header>
        <fieldset disabled={pending} className="rb-filter-body">
          <p className="field-hint">{editing ? "Filters are saved with your report." : "Changes apply to your view only."} Match any selected value within a field and all selected fields together.</p>
          <div className="rb-options">
            <label>Include<select value={draft.filter} onChange={e=>setDraft({...draft,filter:e.target.value as ReportDefinition["filter"]})}>
              {reportSources[kind].filters.map(value=><option key={value} value={value}>{fieldNames[value]}</option>)}
            </select></label>
            {finance && <label>Review month<input type="month" value={draft.month} onChange={e=>setDraft({...draft,month:e.target.value})}/></label>}
            {range && <label>{kind==="cases" ? "Updated from" : "Due from"}<input type="month" value={constraints.from}
              onChange={e=>adjust({from:e.target.value})}/></label>}
            {range && <label>{kind==="cases" ? "Updated through" : "Due through"}<input type="month" value={constraints.through}
              onChange={e=>adjust({through:e.target.value})}/></label>}
          </div>
          <div className="rb-choices" key={session}>
            {[...data.choices].sort((a,b)=>expanded ? Number(b.field===group)-Number(a.field===group) : 0)
              .map(choice=><ValuePicker key={choice.field} choice={choice} expanded={expanded && choice.field===group}
              selected={constraints.picks.find(p=>p.field===choice.field)?.values ?? []} change={values=>pick(choice.field,values)}/>)}
          </div>
          <h3>Group totals</h3>
          <div className="rb-options">
            {(["minimum","maximum"] as const).map(key=><label key={key}>{key==="minimum" ? "Minimum" : "Maximum"} {measure.toLowerCase()}
              <input type="number" min={finance ? undefined : 0} step={finance ? "0.01" : "1"} placeholder="Any"
                value={constraints[key] ?? ""} onChange={e=>adjust({[key]:e.target.value==="" ? null : e.target.valueAsNumber})}/>
            </label>)}
            <label>Group limit<input type="number" min="1" max="1000" step="1" placeholder="All" value={constraints.limit ?? ""}
              onChange={e=>adjust({limit:e.target.value==="" ? null : e.target.valueAsNumber})}/></label>
            <label>Group order<select value={draft.sort} onChange={e=>setDraft({...draft,sort:e.target.value as ReportDefinition["sort"]})}>
              {(["highest","lowest","name"] as const).map(value=><option value={value} key={value}>{fieldNames[value]}</option>)}
            </select></label>
          </div>
          <p className="field-hint">Limits apply after sorting. Totals cover only the groups shown.</p>
        </fieldset>
        <footer>
          {error && <p className="notice error" role="alert">{error}</p>}
          <div className="rb-top">
            <button type="button" className="button button-text" disabled={pending} onClick={()=>{
              setDraft({...def,filter:"all",constraints:noConstraints});setError("");setSession(n=>n+1);
            }}>Clear filters</button>
            <button className="button button-primary" disabled={pending}>{pending ? "Updating…" : "Apply filters"}</button>
          </div>
        </footer>
      </form>
    </dialog>
  </>;
}
