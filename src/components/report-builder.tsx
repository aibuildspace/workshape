"use client";

import Link from "next/link";
import { ExplainReportButton } from "./ai-sidebar";
import { ReportTable } from "./report-result";
import { ReportFilters } from "./report-filters";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowUpRight, Clock3, Pencil, RefreshCw, Sparkles } from "lucide-react";
import type { OpenReport } from "@/lib/report-builder";
import type { ReportResult } from "@/lib/report-data";
import { fieldNames, initialDefinition, reportHref, reportDisplays, reportSources, type ReportDefinition, type ReportSource } from "@/lib/report-fields";
import { drill, generate, preview, publish, save } from "../../app/tools/report-builder/actions";

type Options = keyof typeof fieldNames;
function Select({label,value,options,change}:{
  label:string;value:Options;options:readonly Options[];change:(next:string)=>void;
}) {
  return <label>{label}<select value={value} onChange={e=>change(e.target.value)}>
    {options.map(option=><option key={option} value={option}>{fieldNames[option]}</option>)}
  </select></label>;
}

export function ReportBuilder({saved,initial,sources,ai}:{
  saved:OpenReport|null;initial:ReportResult;sources:ReportSource[];ai:boolean;
}) {
  const router=useRouter();
  const [editing,setEditing]=useState(!saved);
  const [result,setResult]=useState(initial);
  const [title,setTitle]=useState(initial.definition.title);
  const [promptOpen,setPromptOpen]=useState(!saved);
  const [instruction,setInstruction]=useState("");
  const [error,setError]=useState("");
  const [status,setStatus]=useState("");
  const [pending,start]=useTransition();
  const [exploring,setExploring]=useState<ReportResult|null>(null);
  const [view,setView]=useState<ReportDefinition["display"]>(initial.definition.display);
  const active=editing ? result : exploring ?? initial;
  const def=active.definition;
  const source=sources.find(item=>item.key===def.source)!;
  const fields=reportSources[source.kind];
  const valid=!!title.trim() && !/[<>]/.test(title);
  const audience=source.department?.name ?? "the workspace";

  function run(message:string,work:()=>Promise<void>) {
    setStatus(message); setError("");
    start(async()=>{
      try { await work(); }
      catch { setError("Could not confirm the change. Check saved reports before trying again."); }
      finally { setStatus(""); }
    });
  }
  function autoTitle(group:ReportDefinition["group"]) {
    return fields.title.split(" by ")[0]+" by "+fieldNames[group].toLowerCase();
  }
  function update(next:ReportDefinition,reset=false) {
    run("Updating preview…",async()=>{
      const reply=await preview(next);
      if ("error" in reply) return setError(reply.error);
      setResult(reply.result);
      if (reset) {setTitle(reply.result.definition.title);setInstruction("");}
      else if (next.group!==def.group && title===autoTitle(def.group)) {
        setTitle(autoTitle(next.group));
      }
    });
  }
  function applyFilters(next:ReportResult) {
    setError("");
    if (editing) setResult(next);
    else setExploring(next);
  }
  function quickFilter(next:ReportDefinition) {
    run("Updating filters…",async()=>{
      const reply=await preview(next);
      if ("error" in reply) return setError(reply.error);
      applyFilters(reply.result);
    });
  }
  function refresh() {
    if (editing) return update(def);
    run("Refreshing…",async()=>{
      if (exploring) {
        const reply=await preview(def);
        if ("error" in reply) {setExploring(null);setError(reply.error);}
        else setExploring(reply.result);
      }
      router.refresh();
    });
  }
  function suggest() {
    run("Drafting report…",async()=>{
      const reply=await generate({definition:{...def,title},instruction});
      if ("error" in reply) return setError(reply.error);
      if ("question" in reply) return setError(reply.question ?? "Please clarify your report request.");
      setResult(reply.result); setTitle(reply.result.definition.title);
      const sheet=document.getElementById("rb-preview");
      sheet?.focus({preventScroll:true});
      if (window.matchMedia("(max-width: 900px)").matches) sheet?.scrollIntoView({block:"start"});
    });
  }
  function saveDraft() {
    run("Saving…",async()=>{
      const reply=await save({definition:{...def,title},current:saved?.mine ? {id:saved.id,revision:saved.revision} : null});
      if ("error" in reply) return setError(reply.error);
      router.push(reportHref(reply.id));
    });
  }
  function publication(value:boolean) {
    if (!saved) return;
    run(value ? "Publishing…" : "Withdrawing…",async()=>{
      const reply=await publish({id:saved.id,revision:saved.revision,publish:value});
      if ("error" in reply) return setError(reply.error);
      if (!value && !saved.mine) router.replace("/objects");
    });
  }
  function setting(label:string,field:"group"|"display"|"sort"|"measure",options:readonly Options[]) {
    return <Select label={label} value={def[field]} options={options} change={value=>{
      if (field==="display") setResult({...result,definition:{...def,display:value as ReportDefinition["display"]}});
      else update({...def,[field]:value});
    }}/>;
  }
  const message=<>{error && <p role="alert" className="notice error">{error}</p>}
    {status && <p role="status" className="field-hint">{status}</p>}</>;
  return <div className="rb-view">
    <div className="panel rb-controls">
      <ReportFilters key={source.key} data={active} source={source} editing={editing} temporary={!!exploring && !editing}
        busy={pending} onApply={applyFilters} quickFilter={quickFilter}
        reset={()=>{setExploring(null);setView(initial.definition.display);setError("");}}>
        {editing && <label className="rb-source">Data source<select disabled={!!saved} value={source.key}
          onChange={e=>update(initialDefinition(sources.find(s=>s.key===e.target.value)!),true)}>
          {sources.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}
        </select></label>}
        {!editing && <Select label="View as" options={reportDisplays(source.kind)} value={view} change={value=>setView(value as ReportDefinition["display"])}/>}
      </ReportFilters>
      {editing && <section className="rb-editor" aria-label="Report settings">
        <fieldset disabled={pending}>
          <div className="rb-design">
            {setting("Group by","group",fields.groups)}
            {source.kind==="expenses" && setting("Measure","measure",fields.measures)}
            {setting("Display","display",reportDisplays(source.kind))}
            {setting("Sort by","sort",["highest","lowest","name"])}
            {ai && <button type="button" className="button rb-ai-toggle" aria-expanded={promptOpen} aria-controls="rb-ai"
              onClick={()=>setPromptOpen(!promptOpen)}><Sparkles size={15} aria-hidden="true"/>Edit with AI</button>}
          </div>
          {ai ? <form id="rb-ai" hidden={!promptOpen} onSubmit={e=>{e.preventDefault();suggest();}} className="rb-prompt">
            <textarea aria-label="Describe your report" rows={2} maxLength={800} required placeholder={fields.example}
              value={instruction} onChange={e=>setInstruction(e.target.value)}/>
            <button className="button button-primary" disabled={!valid || !instruction.trim()}>
              <Sparkles size={15} aria-hidden="true"/>Draft with AI</button>
            <small>AI receives your request and report settings. Leave sensitive details out.</small>
          </form> : <small>AI is off. Use the controls above or ask the function owner to configure AI in Administration.</small>}
        </fieldset>
      </section>}
    </div>
    {message}
    <section className="panel rb-sheet" id="rb-preview" aria-label="Report preview" tabIndex={-1}>
      <header className="rb-top">
        <div className="rb-title">
          <div className="rb-title-line">
            {editing ? <h2 aria-label={title || "Untitled report"}>
              <label className="rb-rename">
                <input aria-label="Report title" value={title} maxLength={100} placeholder="Untitled report"
                  disabled={pending} onChange={e=>setTitle(e.target.value)}/>
                <Pencil size={15} aria-hidden="true"/>
              </label>
            </h2> : <h2>{def.title}</h2>}
            <span className="rb-state">{editing ? "Unsaved preview" : saved && (saved.published===saved.version ?
              "Published v"+saved.version : "Private v"+saved.version+(saved.published ? " · v"+saved.published+" is live" : ""))}</span>
          </div>
          <div className="rb-meta">
            <span>{source.label}{exploring && !editing ? " · Temporary view" : ""}</span>
            <span><Clock3 size={13} aria-hidden="true"/>Refreshed {active.at.slice(11,19)} UTC</span>
          </div>
          {editing && !valid && <small>Enter a title without angle brackets.</small>}
        </div>
        <div className="rb-actions">
          <ExplainReportButton disabled={pending || (editing && !valid)} context={saved && !editing && !exploring ?
            {report:{id:saved.id,version:saved.version}} :
            {definition:{...def,title:editing ? title : def.title,display:editing ? def.display : view},label:editing ? "Report preview" : "Temporary view"}}/>
          <button className="button button-secondary" disabled={pending} onClick={refresh}>
            <RefreshCw aria-hidden="true" size={14}/>Refresh data</button>
          {editing && <>
            {saved && <button className="button button-text" disabled={pending} onClick={()=>{setEditing(false);setError("");}}>Cancel</button>}
            <button className="button button-primary" onClick={saveDraft} disabled={pending || !valid}>
              {saved?.mine ? "Save new version" : "Save private report"}
            </button>
          </>}
          {!editing && saved && <button className="button button-secondary" disabled={pending} onClick={()=>{
            setResult({...active,definition:{...def,display:view}}); setEditing(true); setTitle(def.title);setError("");setInstruction("");
          }}>{saved.mine ? "Edit report" : "Make a copy"}</button>}
        </div>
      </header>
      {!editing && saved && <>
        {source.canPublish && <div className="rb-actions rb-publish">
          {saved.mine && saved.published!==saved.version && (exploring ?
            <small>Reset to the saved version to review it before publishing.</small> :
            initial.definition.constraints.picks.some(p=>p.field==="process") ?
            <small>Remove the request form filter before publishing. Readers can filter their own forms.</small> :
            <button disabled={pending} className="button button-primary"
            onClick={()=>publication(true)}>Publish to {audience}</button>)}
          {saved.published && <button disabled={pending} className="button button-secondary"
            onClick={()=>publication(false)}>Withdraw v{saved.published}</button>}
          <small>Readers in {audience} see the saved title, layout and filters with their own accessible data.</small>
        </div>}
      </>}
      {active.warning && <p className="notice">{active.warning}</p>}
      <ReportTable key={active.at} data={active} display={editing ? def.display : view} drill={drill}/>
      <footer className="rb-sub"><span>{active.note}</span>
        <Link href={active.href} className="text-link">Open source <ArrowUpRight size={13}/></Link>
      </footer>
    </section>
  </div>;
}
