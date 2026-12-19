import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { aiModelRoute, runRoutedAi } from "./ai-model-routing";
import { generateTracedText } from "./ai-model-trace";
import { runTracedAi } from "./ai-activity";
import { aiModel, aiProviderAvailable } from "./ai-provider";
import { questionDesignRules, resolveDesign } from "./ai-report-builder";
import { questionCatalog, questionInput, questionSources, resolveReport } from "./ask-question";
import { checkReport } from "./report-builder";
import { previewReport, type ReportResult } from "./report-data";
import { designFields, initialDefinition, reportDisplays, reportHref, reportSources, type ReportDefinition } from "./report-fields";
import { WorkflowError } from "./workflow";
import type { ReportReply } from "../components/report-chat";

export const analysisContext=z.strictObject({
  view:questionInput.optional(),
  highlightedGroup:z.string().min(1).max(500).optional(),
  previous:z.string().trim().max(1000).optional(),
  clarification:z.string().trim().max(1200).optional(),
});
export type AnalysisContext=z.infer<typeof analysisContext>;
export const analysisPlan=z.strictObject({
  source:z.enum(["current","saved","people","actions","cases","expenses","clarify","unavailable"]),
  design:designFields.nullable(),
  useHighlight:z.boolean(),
});
// A pending analysis already has a question on the table. The next turn must make progress.
export const continuedAnalysisPlan=analysisPlan.extend({source:analysisPlan.shape.source.exclude(["clarify"])});
type Plan=z.infer<typeof analysisPlan>;

export const analysisGuide=[
  "You can analyse live workspace data. For ordinary conversation, navigation, instructions or app work set analysis to null.",
  "For questions about actual records, totals, breakdowns, anomalies, comparisons or an open report, use analysis. This includes short follow-ups to a prior clarification or report.",
  "Select a source and plan a supported read using the analytics catalog. Set all workspace actions to null, false or empty. Do not answer from memory. Daywide will execute the plan and supply evidence separately.",
  "Use source current for the selected report, preserving its scope and filters. For an unrelated new topic select a fresh available source. For a saved report without a selected view use saved with null design to request the report picker.",
  "Set useHighlight true ONLY when the user asks to zoom in on the previously cited group (that team, that driver, the highlighted group). Use source current, change the grouping if needed, and omit the highlighted value from picks. For a general regrouping or comparison keep useHighlight false.",
  "For a new source default to all records, highest first, and latest month. Use only explicitly requested picks. Follow these design rules only for analysis:",
  questionDesignRules,
  "For analytics use replyKind answer and clarification null. A broad request delegates the choice of what to explore to you. Run one useful analysis immediately. Never ask the user to choose a topic, chart, measure, period or grouping when a reasonable first view is possible.",
  "For an overview, use the current report first, then the subject of the conversation. With no subject, choose a useful accessible source that needs no department choice. For example, 'do some analysis on my data' can start with headcount by department. 'Ask a question' is the tool name, not a request to be interviewed.",
  "Treat an affirmative, an invitation to choose, or a repeated broad request after options as permission to start with the most useful applicable option. Use analytics.previous and analytics.clarification to interpret it. Never repeat the choice.",
  "Reserve source clarify with null design for a material scope decision that prevents a truthful answer. Expenses cover department spending only. Never substitute department totals for personal spending without confirmation. If analytics.clarification is present, give a plan now or use unavailable.",
  "Use source unavailable with null design only if the specific request cannot be answered. State the limitation and a concrete supported next step in answer without asking another question. Never invent a missing source or choose an arbitrary department.",
].join(" ");

function selectedView(actor:Actor,context?:AnalysisContext) {
  const view=context?.view;
  if (!view) return;
  const saved=view.report && resolveReport(actor,view.report,view.definition?.source);
  return {...checkReport(actor,view.definition ?? saved,"question"),saved,report:view.report};
}

function settings(d:ReportDefinition) {
  const {group,measure,display,sort,month,filter,constraints:{picks,...bounds}}=d;
  return {group,measure,display,sort,month,filter,constraints:{...bounds,picks:[]},filteredFields:picks.map(p=>p.field)};
}

export function analysisCatalog(actor:Actor,context?:AnalysisContext) {
  const view=selectedView(actor,context);
  const sources=questionSources(actor);
  const kinds=new Set(sources.map(s=>s.kind));
  return {sources:[...kinds].map(kind=>{
    const {groups,filters,measures}=reportSources[kind];
    return {kind,groups,filters,measures,displays:reportDisplays(kind),requiresDepartment:sources.filter(s=>s.kind===kind).length>1};
  }),current:view && {kind:view.source.kind,...settings(view.definition),hasHighlightedGroup:!!context?.highlightedGroup},
    previous:context?.previous,clarification:context?.clarification};
}

const narrative=z.strictObject({
  headline:z.string(), detail:z.string(), followUps:z.array(z.string()),
});
export type AnalysisFinding={
  headline:string; detail:string; focus:number|null; metric:number; followUps:string[]; groupsReviewed:number;
};

const explainGuide=[
  "You are the analyst reviewing the executed query. Answer the question directly with a short headline and one or two specific sentences of detail. Weigh the evidence, compare contributions and offsets, and acknowledge limitations. No private reasoning, Markdown, links, unsupported causes or predictions.",
  "When the request is broad or the user accepted a suggested direction, open with the most useful finding in the selected scope. Identify the subject in the headline. Explain what stands out in the detail and leave any optional next steps to the follow-up buttons. Do not ask questions in the narrative.",
  "Use ONLY supplied fact tokens for every number, date, percent or group name. Write tokens in braces, e.g. {total.actual} or {g1.name} accounted for {g1.share} of spending. Never type raw digits, currency signs or percent signs outside tokens. Each headline must include a numeric fact.",
  "Choose the most informative group if useful. Refer to at most ONE group across the answer, using BOTH its name token and a numeric token from that group. Labels are deliberately hidden. Do not guess a label. Only refer to this group in detail if possible.",
  "If no groups are returned, cite {groups} and explain that the selection has no matching groups. Do not treat no results as a zero balance. Variance is actual minus budget. GapPercent is absolute variance relative to positive budget. Share is share of actuals or count. Missing facts are unavailable, never zero. For incomplete comparisons avoid conclusions about the gap. Totals apply to displayed groups only. If truncated, avoid global rankings.",
  "When useful, suggest exploring the highlighted group by a different field. Suggest up to two concise follow-up questions that the listed fields can answer. No tokens, figures or group labels in suggestions. No actions.",
].join(" ");

function evidence(data:ReportResult) {
  const money=data.definition.measure!=="count";
  const values:Record<string,string>={};
  const facts:Record<string,string>={groups:String(data.rows.length)};
  const num=new Intl.NumberFormat("en-AU",money ? {minimumFractionDigits:2,maximumFractionDigits:2} : {});
  const percent=new Intl.NumberFormat("en-AU",{style:"percent",maximumFractionDigits:1});
  function add(key:string,row:(number|null)[]) {
    row.forEach((value,i)=>{
      if (value!==null) facts[key+"."+data.columns[i].toLowerCase()]=num.format(money ? value/100 : value);
    });
    if (money && row[1]!==null && row[1]>0 && row[2]!==null) facts[key+".gapPercent"]=percent.format(Math.abs(row[2])/row[1]);
    if (key!=="total" && data.totals[0] && data.totals[0]>0 && row[0]!==null)
      facts[key+".share"]=percent.format(row[0]/data.totals[0]);
  }
  add("total",data.totals);
  const sample=data.rows.slice(0,20);
  sample.forEach((row,i)=>{
    const key="g"+(i+1);
    values[key+".name"]=row.name;
    facts[key+".name"]=data.definition.group==="level" ? (row.name==="Manager" ? "manager group" : "non-manager group") : "hidden";
    add(key,row.values);
  });
  return {facts,values:{...facts,...values},groupsReviewed:sample.length};
}

// Resolve model citations against the exact snapshot. No model-supplied numbers or record identifiers.
function grounded(output:z.infer<typeof narrative>,data:ReportResult,proof:ReturnType<typeof evidence>):AnalysisFinding|null {
  const keys=new Set<string>();
  function render(text:string) {
    const token=/\{([a-zA-Z0-9.]+)\}/g;
    if (/[{}\d%$<>]|https?:/i.test(text.replace(token,""))) return null;
    let valid=true;
    const rendered=text.trim().replace(token,(_,key:string)=>{
      if (!Object.hasOwn(proof.values,key)) { valid=false; return ""; }
      keys.add(key);
      return proof.values[key];
    });
    return valid ? rendered : null;
  }
  const headline=render(output.headline);
  if (!headline || headline.length>650 || ![...keys].some(k=>!k.endsWith(".name"))) return null;
  const detail=render(output.detail);
  if (detail===null || detail.length>1500) return null;
  const groups=new Set([...keys].filter(k=>/^g\d+\./.test(k)).map(k=>k.split(".")[0]));
  const [group]=groups;
  const cited=[...keys].filter(k=>k.startsWith(group+".") && !k.endsWith(".name"));
  if (groups.size>1 || (group && (!keys.has(group+".name") || !cited.length))) return null;
  const metric=data.columns.findIndex(col=>cited.includes(group+"."+col.toLowerCase()));
  return {headline,detail,focus:group ? Number(group.slice(1))-1 : null,metric:metric<0 ? data.index : metric,
    groupsReviewed:proof.groupsReviewed,followUps:[...new Set(output.followUps.map(q=>q.trim()))]
      .filter(q=>q && q.length<=140 && !/[{}\d<>]|https?:/i.test(q)).slice(0,2)};
}

export async function analyseReport(actor:Actor,plan:Plan,question:string,answer:string,context:AnalysisContext|undefined,
  signal:AbortSignal,onModel:(model:string)=>void,onReview?:(groups:number)=>void):Promise<ReportReply> {
  const view=selectedView(actor,context);
  const sources=questionSources(actor);
  const followUp={...context,previous:[context?.previous,question].filter(Boolean).join("\n").slice(-1000),clarification:answer};
  if (plan.source==="unavailable") return {content:answer};
  if (plan.source==="clarify") return {content:answer,context:followUp};
  if (plan.source==="saved") {
    const reports=questionCatalog(actor).reports;
    return {content:reports.length ? "Which saved report should I use?" : "No saved reports are available to you.",
      choices:reports.map(({id,version,title,source})=>({title:title+" · v"+version+" · "+source,question,query:{report:{id,version}}}))};
  }
  const current=plan.source==="current" || plan.source===view?.source.kind ? view : undefined;
  const available=current ? [current.source] : sources.filter(s=>s.kind===plan.source);
  if (!available.length) throw new WorkflowError("This report or its source is unavailable.",404);
  if (available.length>1) return {content:"Which department should I use?",choices:available.map(s=>({
    title:s.label,question,query:{definition:initialDefinition(s)},
  }))};
  const source=available[0];
  const base=current?.definition ?? initialDefinition(source);
  if (!plan.design) throw new WorkflowError("I couldn’t plan this analysis. Try specifying the measure or grouping.",502);
  let definition=resolveDesign(actor,base,plan.design,"question");
  if (plan.useHighlight) {
    const name=context?.highlightedGroup;
    if (!current || !name || !previewReport(actor,base,"question").rows.some(row=>row.name===name))
      throw new WorkflowError("That group is no longer in this report. Refresh the data before drilling down.",409);
    const picks=definition.constraints.picks.filter(p=>p.field!==base.group);
    picks.push({field:base.group,values:[name]});
    definition=checkReport(actor,{...definition,constraints:{...definition.constraints,picks}},"question").definition;
  }
  const read=()=>{
    if (current?.report) resolveReport(actor,current.report,definition.source);
    return {...previewReport(actor,definition,"question"),choices:[]};
  };
  let data=read();
  const proof=evidence(data);
  onReview?.(proof.groupsReviewed);
  const {groups,measures,filters}=reportSources[source.kind];
  const prompt={question,focusedOnHighlightedGroup:plan.useHighlight,previous:context?.previous,clarification:context?.clarification,kind:source.kind,
    query:settings(definition),period:data.period,groups,measures,filters,facts:proof.facts,
    truncated:data.rows.length>proof.groupsReviewed,incomplete:!!data.warning || data.totals.includes(null)};
  let analysis:AnalysisFinding|null=null;
  for (let attempt=0;attempt<2 && !analysis;attempt++) {
    const {output}=await runRoutedAi(aiModelRoute("reasoning"),signal,async model=>{
      onModel(model);
      const result=await generateTracedText({model:aiModel(model),system:explainGuide,
        prompt:JSON.stringify({...prompt,...(attempt ? {retry:"Use exact fact tokens in braces. Include a total or {groups} in headline. Cite at most one group with its name and value."} : {})}),
        output:Output.object({schema:narrative}),abortSignal:signal,maxRetries:0,maxOutputTokens:1800});
      return result.output;
    });
    const fresh=read();
    if (JSON.stringify(fresh.totals)!==JSON.stringify(data.totals) || fresh.period!==data.period || fresh.note!==data.note || fresh.warning!==data.warning ||
        JSON.stringify(fresh.rows)!==JSON.stringify(data.rows))
      throw new WorkflowError("The report changed during analysis. Ask again for the latest figures.",409);
    data=fresh;
    analysis=grounded(output,data,proof);
  }
  if (!analysis) throw new WorkflowError("I couldn’t verify the figures in the explanation. Please retry.",502);
  const origin=current?.report && current.saved ? {...current.report,title:current.saved.title,href:reportHref(current.report.id)} : null;
  return {content:"Report analysis",answer:{data,origin,source:{kind:source.kind,label:source.label},analysis}};
}


// Reuse the exact query on refresh. Only the interpretation needs another model pass.
export async function refreshAnalysis(actor:Actor,raw:unknown,signal:AbortSignal) {
  const input=questionInput.safeParse(raw);
  if (!input.success) throw new WorkflowError("Choose a report to refresh.");
  const context={view:input.data};
  const selected=selectedView(actor,context)!;
  if (!aiProviderAvailable()) throw new WorkflowError("AI is offline. Open a quick view to explore the data.",503);
  const {source,...design}=selected.definition;
  design.constraints={...design.constraints,picks:[]};
  let model=aiModelRoute("reasoning").model;
  const {result}=await runTracedAi(selected.current,"chat",null,()=>analyseReport(selected.current,
    {source:"current",useHighlight:false,design},"Summarise this refreshed report and its most significant comparison.","",
    context,signal,used=>{model=used;}),
    {modelRoute:()=>({model,guidance:null,promptVersion:"analysis-refresh-v1"})});
  return result;
}
