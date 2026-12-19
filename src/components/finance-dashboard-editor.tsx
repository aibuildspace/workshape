"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, RefreshCw, Sparkles } from "lucide-react";
import { dashboardBlocks, defaultLayout, type DashboardLayout } from "@/lib/finance-dashboard-fields";
import type { FinancialReport } from "@/lib/finance-reports";
import { publishDashboardLayout, requestDashboardEdit } from "../../app/finance/actions";

type Block = DashboardLayout["blocks"][number];
export type LayoutDraft = {revision:number; layout:DashboardLayout};

export function DashboardEditor({id,page,canManage,aiAvailable,draft,setDraft}:{
  id:string; page:NonNullable<FinancialReport["page"]>; canManage:boolean; aiAvailable:boolean;
  draft:LayoutDraft|null; setDraft:(draft:LayoutDraft|null)=>void;
}) {
  const router = useRouter();
  const [pending,start] = useTransition();
  const [instruction,setInstruction] = useState("");
  const [status,setStatus] = useState("");
  const [error,setError] = useState("");
  const [refreshing,refresh] = useTransition();
  const busy = pending || refreshing;
  const layout = draft?.layout ?? page.layout;
  const stale = draft && draft.revision!==page.revision;
  const valid = !!layout.title.trim() && !/[<>]/.test(layout.title);
  function edit(change:Partial<DashboardLayout>,message="") {
    if (draft) setDraft({...draft,layout:{...layout,...change}});
    setError(""); setStatus(message);
  }
  function move(index:number,step:number) {
    const blocks = [...layout.blocks];
    blocks.splice(index+step,0,...blocks.splice(index,1));
    edit({blocks});
  }
  function propose() {
    if (!draft || !instruction.trim() || busy) return;
    setError(""); setStatus("Preparing a layout…");
    start(async()=>{
      try {
        const result = await requestDashboardEdit(id,{...draft,instruction});
        setStatus("");
        if ("error" in result) setError(result.error);
        else if (result.layout) edit(result.layout,"AI draft ready. Review the preview below before publishing.");
        else setStatus(result.question);
      } catch { setStatus(""); setError("Could not request an edit. Your draft is still here."); }
    });
  }
  function publish() {
    if (!draft || busy) return;
    setError(""); setStatus("Publishing…");
    start(async()=>{
      try {
        const result = await publishDashboardLayout(id,draft);
        if (result.error) { setStatus(""); setError(result.error); return; }
        setDraft(null); setInstruction(""); setStatus("Published layout v"+result.revision+".");
        const url = new URL(window.location.href);
        if (url.searchParams.has("breakdown")) {
          url.searchParams.delete("breakdown");
          router.replace(url.pathname+url.search,{scroll:false});
        } else router.refresh();
      } catch { setStatus(""); setError("Could not confirm publication. Refresh to check the latest version."); }
    });
  }
  return <div className="dashboard-controls">
    <div className="dashboard-toolbar">
      <span>Ledger and approved budgets · Refreshed <time dateTime={page.refreshedAt}>{page.refreshedAt.slice(11,19)} UTC</time></span>
      <button className="button button-secondary" type="button" disabled={busy} onClick={()=>refresh(()=>router.refresh())}>
        <RefreshCw size={15} aria-hidden="true"/>{refreshing ? "Refreshing…" : "Refresh data"}
      </button>
      {canManage && !draft && <button className="button button-primary" type="button" disabled={busy} onClick={()=>{
        setStatus(""); setError(""); setDraft({revision:page.revision,layout:page.layout});
      }}><Sparkles aria-hidden="true" size={15}/>Edit dashboard</button>}
    </div>
    {draft && canManage && <section aria-label="Edit dashboard" className="dashboard-editor" id="dashboard-editor" tabIndex={-1}>
      <div className="dashboard-setting-head">
        <strong>Draft for this department</strong>
        {page.revision>0 && <label>Restore layout<select value="" disabled={busy} onChange={e=>{
          const version=page.previous.find(item=>item.revision===Number(e.target.value));
          if (e.target.value) edit(version?.layout ?? defaultLayout,"Previous layout loaded for review. Current figures are unchanged.");
        }}>
          <option value="">Choose version</option>
          {page.previous.map(item=><option key={item.revision} value={item.revision}>v{item.revision} · {item.at.slice(0,10)}</option>)}
          <option value="0">Original layout</option>
        </select></label>}
      </div>
      {aiAvailable ? <form onSubmit={e=>{e.preventDefault();propose();}}>
        <label>Describe your edit<textarea rows={2} maxLength={600} value={instruction} disabled={busy}
          placeholder="Show the largest variances first, then three months of expenses as a table."
          onChange={e=>setInstruction(e.target.value)}/></label>
        <button className="button button-secondary" disabled={busy || !instruction.trim() || !valid || !!stale}>Suggest layout</button>
        <p className="field-hint">AI receives your instructions and draft layout only. Leave sensitive details out of the request.</p>
      </form> : <p className="field-hint">AI editing is unavailable. Use the controls below to preview and publish your changes.</p>}
      <fieldset disabled={busy} className="dashboard-manual">
        <legend className="sr-only">Layout settings</legend>
        <div className="dashboard-options">
          <label>Dashboard title<input value={layout.title} maxLength={80} onChange={e=>edit({title:e.target.value})}/></label>
          <label>Default grouping<select value={layout.grouping} onChange={e=>edit({grouping:e.target.value==="category"?"category":"organisation"})}>
            <option value="organisation">Organisation</option><option value="category">Expense category</option>
          </select></label>
          {layout.blocks.includes("trend") && <>
            <label>Trend length<select value={layout.months} onChange={e=>edit({months:e.target.value==="3"?"3":"6"})}>
              <option value="3">3 months</option><option value="6">6 months</option>
            </select></label>
            <label>Trend display<select value={layout.chart} onChange={e=>edit({chart:e.target.value==="table"?"table":"bars"})}>
              <option value="bars">Bars and values</option><option value="table">Table</option>
            </select></label>
          </>}
        </div>
        <div className="dashboard-blocks">{[...layout.blocks,...(Object.keys(dashboardBlocks) as Block[]).filter(b=>!layout.blocks.includes(b))].map((block,i)=>{
          const name=dashboardBlocks[block], shown=layout.blocks.includes(block);
          return <div key={block}>
            <label><input type="checkbox" checked={shown} disabled={shown && layout.blocks.length===1}
              onChange={()=>edit({blocks:shown ? layout.blocks.filter(b=>b!==block) : [...layout.blocks,block]})}/>{name}</label>
            {shown && <>
              <button type="button" aria-label={"Move "+name+" up"} disabled={!i} onClick={()=>move(i,-1)}><ArrowUp size={16}/></button>
              <button type="button" aria-label={"Move "+name+" down"} disabled={i===layout.blocks.length-1} onClick={()=>move(i,1)}><ArrowDown size={16}/></button>
            </>}
          </div>;
        })}</div>
      </fieldset>
      <p className="field-hint">Expense detail stays available for drill-down. Publishing changes the shared layout for everyone in this department.</p>
      {stale && <p role="alert">Another layout was published. Cancel this draft to start from the latest version.</p>}
      {!valid && <p role="alert">Enter a title without angle brackets.</p>}
      <div className="button-group">
        <a className="text-link" href="#layout-preview">View preview ↓</a>
        <button className="button button-secondary" disabled={busy} type="button" onClick={()=>{
          setDraft(null); setInstruction(""); setError(""); setStatus("");
        }}>Cancel</button>
        <button className="button button-primary" type="button" onClick={publish} disabled={!valid || !!stale || busy ||
          JSON.stringify(page.layout)===JSON.stringify(layout)}>Publish dashboard</button>
      </div>
    </section>}
    {status && <p className="field-hint" role="status">{status}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
