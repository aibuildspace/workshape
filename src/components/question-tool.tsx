"use client";

import { ReportTable } from "./report-result";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { loadSources, questionDrill } from "../../app/tools/ask-a-question/actions";
import { answerSummary, nextQuestions, questionScope } from "@/lib/question-analysis";
import { fieldNames, reportDisplays, type ReportDefinition } from "@/lib/report-fields";
import { answerQuery, reportExamples, type ReportAnswer, type ReportChoice, type ReportQuery } from "./report-chat";
import "../../app/tools/report-builder/reports.css";
import "./question-tool.css";

type Choose=(question:string,query:ReportQuery)=>void;

export function ReportStarters({choose,disabled}:{choose:Choose;disabled:boolean}) {
  const [choices,setChoices]=useState<ReportChoice[]>();
  const [error,setError]=useState("");
  useEffect(()=>{
    void loadSources().then(catalog=>{
      if ("error" in catalog) setError(catalog.error);
      else setChoices(reportExamples(catalog));
    }).catch(()=>setError("Couldn’t load reports. Try opening the list again."));
  },[]);
  if (error) return <p role="alert">{error}</p>;
  if (!choices) return <p role="status">Loading reports…</p>;
  return <div className="aq-starters" role="group" aria-label="Reports and quick questions">
    {choices.map(({title,question,query},index)=><button key={index} type="button" disabled={disabled}
      onClick={()=>choose(question,query)}>{title}</button>)}
  </div>;
}

function Calculation({data,source,analysis}:ReportAnswer) {
  const {definition:d}=data;
  return <details className="aq-method">
    <summary>{analysis ? "How I analysed this" : "How this was calculated"}</summary>
    <dl>
      <dt>Source</dt><dd>{source.label} · {data.at.slice(0,10)} {data.at.slice(11,19)} UTC</dd>
      <dt>Included</dt><dd>{questionScope(data)}</dd>
      <dt>Calculation</dt><dd>{source.kind==="expenses"
        ? "Sum actuals and recorded budgets by "+fieldNames[d.group].toLowerCase()+". Variance is actuals minus budget."
        : "Count each matching record once by "+fieldNames[d.group].toLowerCase()+"."}</dd>
      {analysis && <><dt>AI review</dt><dd>Reviewed the totals and {analysis.groupsReviewed} of {data.rows.length} groups in report order. Daywide checked the cited figures against the latest results.</dd></>}
      <dt>Order</dt><dd>{fieldNames[d.sort]}{d.sort!=="name" ? " · "+fieldNames[d.measure] : ""}</dd>
      <dt>Coverage</dt><dd>{data.note} {d.constraints.limit!==null && "Totals only include groups kept after sorting."}</dd>
    </dl>
  </details>;
}

export default function ReportMessage({answer,disabled,choose,refresh}:{
  answer:ReportAnswer;disabled:boolean;choose:Choose;refresh:()=>void;
}) {
  const {data,source,origin,analysis}=answer;
  const {report,label}=answerQuery(answer);
  const [display,setDisplay]=useState<ReportDefinition["display"]>(data.definition.display);
  const summary=analysis ? {...analysis,row:analysis.focus===null ? undefined : data.rows[analysis.focus]} : answerSummary(data,source.kind);
  const evidence=summary?.row;
  const centres=data.definition.constraints.picks.find(p=>p.field==="centre")?.values;
  const scope=[!analysis && "Quick view",origin ? origin.title+" · v"+origin.version : label!==source.label && label,
    questionScope(data,true)].filter(Boolean).join(" · ");
  return <section className="rb-view aq-tool" aria-label="Answer">
    {scope && <div className="rb-title">{scope}</div>}
    {answer.data.warning && <p className="notice">{answer.data.warning}</p>}
    <ReportTable key={answer.data.at} data={answer.data} display={display} highlight={evidence?.name}
      drill={request=>questionDrill({...request,report})}
      introduction={(cite,loading)=><div className="aq-insight">
        {summary && <>
          <h2>{summary.headline}&nbsp;<button className="aq-cite" type="button" aria-label="Source 1, show calculation"
            onClick={e=>{const method=e.currentTarget.closest(".aq-insight")?.querySelector("details");if(method) method.open=true;}}>[1]</button></h2>
          {summary.detail && <p>{summary.detail}{evidence && <>&nbsp;<button className="aq-cite" type="button" disabled={loading}
            aria-label={"Source 2, view records for "+evidence.name} onClick={()=>cite(evidence,summary.metric)}>[2]</button></>}</p>}
        </>}
        <div className="aq-references">
          <div className="aq-sources" aria-label="Sources" role="group">
            <strong>Sources</strong>
            {origin && <Link href={origin.href}>{origin.title} · v{origin.version} <ArrowUpRight size={13}/></Link>}
            <Link href={answer.data.href}>[1] {source.label} {answer.data.period}{centres?.length===1 && " · "+centres[0]} <ArrowUpRight size={13}/></Link>
            {summary && evidence && <button type="button" disabled={loading} onClick={()=>cite(evidence,summary.metric)}>
              [2] {evidence.name} · {evidence.count} {evidence.count===1 ? "record" : "records"}
            </button>}
          </div>
          <Calculation {...answer}/>
        </div>
      </div>}/>
    <footer className="rb-sub">
      <span>Updated {data.at.slice(11,19)} UTC</span>
      <div className="rb-actions">
        <label>View as<select value={display} onChange={e=>setDisplay(e.target.value as ReportDefinition["display"])}>
          {reportDisplays(source.kind).map(item=><option key={item} value={item}>{fieldNames[item]}</option>)}
        </select></label>
        <button type="button" className="button button-secondary" disabled={disabled} onClick={refresh}>
          <RefreshCw size={14}/>Refresh data</button>
      </div>
    </footer>
    <div className="aq-next" role="group" aria-label="Explore this answer">
      {analysis ? analysis.followUps.map(question=><button type="button" disabled={disabled} key={question}
        onClick={()=>choose(question,answerQuery(answer))}>{question}</button>) : nextQuestions(data,source.kind).map(step=><button type="button" disabled={disabled} key={step.question}
        onClick={()=>choose(evidence && step.question.includes(evidence.name)
          ? "Break down the highlighted group by "+fieldNames[step.definition.group].toLowerCase()+"." : step.question,
          {report,label,definition:{...step.definition,
          display:step.definition.display===data.definition.display ? display : step.definition.display}})}>{step.question}</button>)}
    </div>
  </section>;
}
