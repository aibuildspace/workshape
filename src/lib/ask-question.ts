import { z } from "zod";
import type { Actor } from "./accounts";
import { aiProviderAvailable } from "./ai-provider";
import { suggestReport } from "./ai-report-builder";
import { availableReportSources, checkReport, listReports, openReport } from "./report-builder";
import { drillReport, previewReport } from "./report-data";
import { drillInput, reportHref, requestReport } from "./report-fields";
import { WorkflowError } from "./workflow";

const reference=z.strictObject({id:z.uuid(),version:z.number().int().positive()});
export type ReportReference=z.infer<typeof reference>;
export const questionInput=requestReport.partial().extend({report:reference.optional()})
  .refine(value=>!!value.definition || !!value.report);
export const questionDrillInput=drillInput.extend({report:reference.optional()});

export function questionSources(actor:Actor) {
  return availableReportSources(actor,"question").map(({key,label,kind})=>({key,label,kind}));
}

export function questionCatalog(actor:Actor) {
  const sources=questionSources(actor);
  const reports=listReports(actor).map(({id,version,title,source})=>({id,version,title,source:source.label}));
  return {sources,reports};
}

// Check the viewer’s report version independently of their access to the underlying records.
export function resolveReport(actor:Actor,reference:ReportReference,source?:string) {
  const report=openReport(actor,reference.id);
  if (report.version!==reference.version || (source && source!==report.definition.source))
    throw new WorkflowError("This report version is unavailable. Reopen the report to use the current version.",404);
  return report.definition;
}

export function drillQuestion(actor:Actor,raw:unknown) {
  const {report,...request}=questionDrillInput.parse(raw);
  if (report) resolveReport(actor,report,request.definition.source);
  return drillReport(actor,request,"question");
}

export async function answerQuestion(actor:Actor,raw:unknown,signal:AbortSignal) {
  const input=questionInput.safeParse(raw);
  if (!input.success) throw new WorkflowError("Choose a report or source and enter up to 800 characters.");
  const {report,instruction}=input.data;
  const original=report && resolveReport(actor,report,input.data.definition?.source);
  const {definition,current,source}=checkReport(actor,input.data.definition ?? original,"question");
  let query=definition;
  if (instruction) {
    if (!aiProviderAvailable()) throw new WorkflowError("AI is offline. Choose a quick question to explore your data.",503);
    const proposal=await suggestReport(current,{definition,instruction},signal,"question");
    if (report) resolveReport(current,report,definition.source);
    if (!proposal.definition) return {clarify:proposal.question};
    query=proposal.definition;
  } else if (!input.data.definition && definition.display==="table") {
    query={...definition,display:definition.measure==="actual" ? "compare" : "bars"};
  }
  const result=previewReport(current,query,"question");
  const {minimum,maximum,limit}=query.constraints;
  // Illustrate the gap in a comparison report. Leave measure-dependent selections intact.
  if (!input.data.definition && !instruction && ["compare","combo","scatter"].includes(query.display) &&
      result.totals[2]!==null && minimum===null && maximum===null && limit===null) {
    result.definition={...query,measure:"variance",display:"bars",sort:result.totals[2]!<0 ? "lowest" : "highest"};
    result.index=2;
    const direction=result.definition.sort==="lowest" ? 1 : -1;
    result.rows.sort((a,b)=>direction*(a.values[2]!-b.values[2]!) || a.name.localeCompare(b.name));
  }
  const origin=report && original ? {...report,title:original.title,href:reportHref(report.id)} : null;
  return {result:{...result,choices:[]},origin,source:{label:source.label,kind:source.kind}};
}
