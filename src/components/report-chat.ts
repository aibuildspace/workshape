import { ask, refreshAnswer } from "../../app/tools/ask-a-question/actions";
import type { questionCatalog, ReportReference } from "@/lib/ask-question";
import type { AnalysisFinding, AnalysisContext } from "@/lib/assistant-analysis";
import { initialDefinition, type ReportDefinition } from "@/lib/report-fields";
import type { ReportResult } from "@/lib/report-data";

type Catalog=ReturnType<typeof questionCatalog>;
type Source=Catalog["sources"][number];
export type ReportContext={report:ReportReference} | {definition:ReportDefinition;label:string};
export type ReportQuery={definition?:ReportDefinition;report?:ReportReference;label?:string;highlightedGroup?:string};
export type ReportChoice={title:string;question:string;query:ReportQuery};
export type ReportAnswer={
  data:ReportResult;source:Pick<Source,"label"|"kind">;
  origin:(ReportReference & {title:string;href:string})|null;
  label?:string;analysis?:AnalysisFinding;
};
export type ReportReply={
  content:string;answer?:ReportAnswer;choices?:ReportChoice[];context?:AnalysisContext;error?:boolean;retry?:ReportQuery;
};

export function answerQuery(answer:ReportAnswer):ReportQuery {
  const {data,origin,label,analysis}=answer;
  const highlightedGroup=analysis?.focus!=null ? data.rows[analysis.focus]?.name : undefined;
  return {definition:data.definition,label,highlightedGroup,report:origin ? {id:origin.id,version:origin.version} : undefined};
}

export function reportExamples(catalog:Catalog):ReportChoice[] {
  const choices:ReportChoice[]=catalog.reports.map(({title,id,version,source})=>({
    title:title+" · v"+version+" · "+source,question:"Explain this saved report.",query:{report:{id,version}},
  }));
  for (const source of catalog.sources) {
    const base=initialDefinition(source);
    const offer=(question:string,design:Partial<ReportDefinition>)=>choices.push({
      title:question+" · "+source.label,question,query:{definition:{...base,...design}},
    });
    switch (source.kind) {
      case "people":
        offer("How many people are in each department?",{});
        offer("What share of employees are managers?",{group:"level",display:"donut"});
        break;
      case "cases":
        offer("How many cases are in each status?",{display:"columns"});
        offer("Which forms need my attention?",{group:"process",filter:"assigned"});
        break;
      case "actions":
        offer("Who has overdue actions?",{filter:"overdue"});
        offer("When are open actions due?",{group:"due",filter:"open",display:"columns",sort:"name"});
        break;
      case "expenses":
        offer("How do actuals compare with budget?",{display:"combo"});
        offer("How much did each team spend?",{group:"team"});
    }
  }
  return choices;
}

export async function queryReport(query:ReportQuery,review:boolean):Promise<ReportReply> {
  const {label,definition,report}=query;
  if (review) {
    const reply=await refreshAnswer({definition,report});
    if ("denied" in reply) return {content:reply.error,error:true,retry:reply.denied ? undefined : query};
    if (reply.answer) reply.answer.label=label;
    return reply;
  }
  const reply=await ask({definition,report});
  if ("error" in reply) return {content:reply.error,error:true,retry:reply.denied ? undefined : query};
  if (reply.clarify) return {content:reply.clarify};
  if (!reply.result || !reply.source) throw new Error("Missing report result");
  return {content:"Report answer",answer:{data:reply.result,origin:reply.origin,source:reply.source,label}};
}

// Keep a recipe for a fresh, permission-checked read. Never persist report titles, selections or result rows.
export function replayFor(answer:ReportAnswer) {
  const {definition,report}=answerQuery(answer);
  if (!definition || definition.constraints.picks.length) return undefined;
  return {definition:{...definition,title:"Report"},report};
}


// The stored history contains no findings. Reuse the tab's interpretation only for identical data.
export async function recheckReport(snapshot:ReportAnswer):Promise<ReportReply|undefined> {
  try {
    const reply=await queryReport(answerQuery(snapshot),false);
    if (!reply.answer) return;
    const evidence=({data,origin,source}:ReportAnswer)=>JSON.stringify([
      origin?.id,origin?.version,origin?.title,source.kind,source.label,
      data.period,data.note,data.warning,data.columns,data.totals,data.rows.map(row=>[row.name,row.count,row.values]),
    ]);
    if (evidence(snapshot)!==evidence(reply.answer)) return;
    reply.answer.analysis=snapshot.analysis;
    return reply;
  } catch {
    // Leave the manual refresh option available if the source cannot be checked.
    return;
  }
}
