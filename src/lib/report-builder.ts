import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { financeDepartments, reportsInstalled } from "./finance";
import { teamToolCatalog } from "./team-tools";
import { canManageDomain, WorkflowError } from "./workflow";
import { assistantEnabled } from "./assistant-settings";
import { reportBuilderEnabled } from "./report-settings";
import { publishReportInput, reportDefinition, reportDisplays, reportSources, saveReportInput, type ReportSource } from "./report-fields";

function unavailable() { return new WorkflowError("This report or its source is unavailable.",404); }
// The server entry point chooses the tool. Saved versions belong only to the builder.
export type ReportTool="builder"|"question";
function currentActor(actor:Actor,tool:ReportTool="builder") {
  const current=accountById(actor.id);
  if (!current || !(tool==="question" ? assistantEnabled() : reportBuilderEnabled())) throw unavailable();
  return current;
}

export function availableReportSources(actor:Actor,tool:ReportTool="builder") {
  return sourcesFor(currentActor(actor,tool));
}
function sourcesFor(current:Actor) {
  const owner=current.role==="function_owner";
  const sources:ReportSource[]=[
    {key:"people",kind:"people",label:reportSources.people.name,canPublish:owner},
    {key:"cases",kind:"cases",label:reportSources.cases.name,canPublish:owner},
  ];
  function add(kind:"actions"|"expenses",id:string,name:string) {
    sources.push({key:kind+"/"+id,kind,label:reportSources[kind].name+" · "+name,department:{id,name},
      canPublish:canManageDomain(current,id)});
  }
  for (const {id,name} of financeDepartments(current)) if (reportsInstalled(id)) add("expenses",id,name);
  for (const item of teamToolCatalog(current)) if (item.id==="action-tracker") add("actions",item.domainId,item.domainName);
  return sources;
}

export function checkReport(actor:Actor,raw:unknown,tool:ReportTool="builder") {
  const current=currentActor(actor,tool);
  const parsed=reportDefinition.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the report title, month and fields.");
  const definition=parsed.data;
  const source=sourcesFor(current).find(s=>s.key===definition.source);
  if (!source) throw unavailable();
  const fields=reportSources[source.kind];
  if (!reportDisplays(source.kind).includes(definition.display))
    throw new WorkflowError("Choose a chart supported by this source.");
  if (!fields.groups.some(g=>g===definition.group) || !fields.filters.some(f=>f===definition.filter) ||
      !fields.measures.some(m=>m===definition.measure) || (source.kind!=="expenses" && definition.month))
    throw new WorkflowError("Choose a grouping, filter and measure supported by this source.");
  const {picks,from,through,minimum,maximum}=definition.constraints;
  if (picks.some(p=>!fields.groups.some(g=>g===p.field)) || new Set(picks.map(p=>p.field)).size!==picks.length)
    throw new WorkflowError("Choose each filter field once from the selected source.");
  if ((from || through) && source.kind!=="actions" && source.kind!=="cases")
    throw new WorkflowError("A month range requires an Action tracker or case report.");
  if (from && through && from>through) throw new WorkflowError("Choose a start month before or equal to the end month.");
  if (minimum!==null && maximum!==null && minimum>maximum)
    throw new WorkflowError("Minimum cannot exceed maximum.");
  if ([minimum,maximum].some(n=>n!==null && (source.kind==="expenses" ?
    Number(n.toFixed(2))!==n : !Number.isInteger(n) || n<0)))
    throw new WorkflowError("Use whole non-negative counts or amounts with up to two decimal places.");
  return {current,source,definition};
}

type StoredReport = {id:string;author:string;source:string;draft:number;published:number|null;revision:number};
function stored(id:string) {
  const row=db().prepare("SELECT id,author_id AS author,source,draft,published,revision FROM saved_reports WHERE id=?")
    .get(id) as StoredReport|undefined;
  if (!row) throw unavailable();
  return row;
}

function visibleReports(actor:Actor,id?:string) {
  const current=currentActor(actor);
  const sources=new Map(sourcesFor(current).map(s=>[s.key,s]));
  // Resolve the visible version before reading any titles. Readers never get another author's private draft.
  const rows=db().prepare(`SELECT r.id,r.source,r.author_id AS author,r.revision,r.published,
      v.version,v.definition,u.name AS creator
    FROM saved_reports r JOIN report_versions v ON v.report_id=r.id
      AND v.version=CASE WHEN r.author_id=? THEN r.draft ELSE r.published END
    JOIN users u ON u.id=r.author_id WHERE (r.author_id=? OR r.published IS NOT NULL)
      AND (? IS NULL OR r.id=?) ORDER BY v.saved_at DESC`)
    .all(current.id,current.id,id??null,id??null);
  return rows.flatMap(row=>{
    const source=sources.get(String(row.source));
    if (!source) return [];
    const mine=row.author===current.id;
    const definition=reportDefinition.parse(JSON.parse(String(row.definition)));
    if (definition.source!==source.key) return [];
    return [{id:String(row.id),mine,creator:String(row.creator),source,definition,version:Number(row.version),
      published:row.published===null ? null : Number(row.published),
      revision:mine || source.canPublish ? Number(row.revision) : null}];
  });
}

export function listReports(actor:Actor) {
  if (!reportBuilderEnabled()) return [];
  return visibleReports(actor).map(({id,mine,source,definition,version,published,creator})=>({
    id,mine,source,title:definition.title,version,published,creator,
  }));
}
export function openReport(actor:Actor,id:unknown) {
  if (!z.uuid().safeParse(id).success) throw unavailable();
  const report=visibleReports(actor,String(id))[0];
  if (!report) throw unavailable();
  checkReport(actor,report.definition);
  return report;
}
export type OpenReport = ReturnType<typeof openReport>;

function recordEvent(id:string,revision:number,version:number,action:string,actor:Actor) {
  db().prepare(`INSERT INTO report_events(report_id,revision,version,action,actor_id,occurred_at)
    VALUES(?,?,?,?,?,?)`).run(id,revision,version,action,actor.id,new Date().toISOString());
}
function checkRevision(row:StoredReport,revision:number) {
  if (row.revision!==revision) throw new WorkflowError("This report changed. Reopen it before saving or publishing.",409);
}

export function saveReport(actor:Actor,raw:unknown) {
  const input=saveReportInput.safeParse(raw);
  if (!input.success) throw new WorkflowError("Check the report and try again.");
  return transaction(()=>{
    const {current,definition}=checkReport(actor,input.data.definition);
    const previous=input.data.current;
    const id=previous?.id ?? randomUUID();
    let version=1, revision=1;
    if (previous) {
      const row=stored(id);
      if (row.author!==current.id || row.source!==definition.source) throw unavailable();
      checkRevision(row,previous.revision);
      version=row.draft+1;
      revision=row.revision+1;
      db().prepare("UPDATE saved_reports SET draft=?,revision=? WHERE id=?").run(version,revision,id);
    } else {
      db().prepare("INSERT INTO saved_reports(id,author_id,source,revision,draft) VALUES(?,?,?,?,?)")
        .run(id,current.id,definition.source,revision,version);
    }
    db().prepare("INSERT INTO report_versions(report_id,version,definition,saved_at) VALUES(?,?,?,?)")
      .run(id,version,JSON.stringify(definition),new Date().toISOString());
    recordEvent(id,revision,version,"saved",current);
    return id;
  });
}

export function changePublication(actor:Actor,raw:unknown) {
  const input=publishReportInput.safeParse(raw);
  if (!input.success) throw new WorkflowError("Check the report version.");
  return transaction(()=>{
    const {id,publish,revision}=input.data;
    const current=currentActor(actor);
    const report=openReport(current,id);
    if (!report.source.canPublish || (publish && !report.mine) || (!publish && !report.published)) throw unavailable();
    if (publish && report.source.kind==="cases" && report.definition.constraints.picks.some(p=>p.field==="process"))
      throw new WorkflowError("Remove the request form filter before workspace publication. Readers can choose their own forms.");
    const row=stored(id);
    checkRevision(row,revision);
    if (publish && row.draft===row.published) throw new WorkflowError("This version is already published.",409);
    db().prepare("UPDATE saved_reports SET published=?,revision=revision+1 WHERE id=?").run(publish?row.draft:null,id);
    recordEvent(id,revision+1,publish?row.draft:row.published!,publish?"published":"withdrawn",current);
  });
}
