import type { Actor } from "./accounts";
import { db } from "./db";
import { reportExpenses } from "./finance-reports";
import { employeeList } from "./organisation";
import { checkReport, type ReportTool } from "./report-builder";
import { drillInput, fieldNames, reportSources, type ReportDefinition } from "./report-fields";
import { teamToolScope, workDate } from "./team-tools";
import { teamActionHref } from "./team-views";
import { listCases, WorkflowError } from "./workflow";

type Line = {label:string; detail:string; href:string; group:string; values:(number|null)[]};

function data(actor:Actor,raw:unknown,tool:ReportTool="builder") {
  const {current,definition,source}=checkReport(actor,raw,tool);
  const {filter,group,month}=definition;
  const {picks,from,through}=definition.constraints;
  const lines:Line[]=[];
  type Field=ReportDefinition["group"];
  const fields=reportSources[source.kind].groups;
  const options=new Map<Field,Set<string>>();
  for (const field of fields) options.set(field,new Set());
  function collect(dimensions:Partial<Record<Field,string>>,line:Omit<Line,"group">,matches:boolean,date?:string) {
    // Choices are derived only from this viewer's source. Keep them available when a filter returns no rows.
    for (const field of fields) options.get(field)!.add(dimensions[field]!);
    if (!matches || ((from || through) && (!date || date<from || (through && date>through)))) return;
    if (!picks.every(({field,values})=>values.includes(dimensions[field]!))) return;
    lines.push({...line,group:dimensions[group]!});
  }
  const count=[1];
  let note="",warning="",href="",period="";
  switch(source.kind) {
    case "people": {
      note="Active accounts and directory entries. Department uses the Employee list label.";
      href="/objects/employees";
      for (const person of employeeList(current).people) {
        if (person.archived) continue;
        const department=person.department || "No department";
        const job=person.jobTitle || "No job title";
        collect({department,jobTitle:job,level:person.isManager ? "Manager" : "Other staff"},
          {label:person.name,detail:job+" · "+department,href:href+"?person="+person.id,values:count},
          filter==="all" || (filter==="managers" ? person.isManager : !person.isManager));
      }
      break;
    }
    case "cases": {
      note="Each viewer sees only their own accessible cases. Update months use UTC.";
      href="/work";
      for (const item of listCases(current)) {
        const status=item.status.replaceAll("_"," "),updated=item.updatedAt.slice(0,7);
        collect({process:item.name,status,updated},
          {label:item.name,detail:status+" · "+item.updatedAt.slice(0,10),href:"/cases/"+item.id,values:count},
          filter==="all" || (filter==="assigned" ? item.needsAction : item.isRequester),updated);
      }
      break;
    }
    case "actions": {
      const id=source.department!.id;
      teamToolScope(current,id,"action-tracker");
      const today=workDate();
      note="Overdue means open and due before "+today+" in Sydney.";
      href="/team/"+id+"?view=actions";
      const rows=db().prepare(`SELECT a.id,a.title,a.status,a.due_date AS due,a.assignee_id AS assignee,u.name FROM team_actions a
        JOIN users u ON u.id=a.assignee_id WHERE a.domain_id=? ORDER BY a.due_date,a.id`).all(id) as
        {id:string;title:string;status:string;due:string|null;assignee:string;name:string}[];
      for (const item of rows) {
        const status=item.status==="open" ? "Open" : "Completed",due=item.due?.slice(0,7);
        const matches=filter==="all" || filter===item.status || (filter==="undated" && !item.due) ||
          (filter==="mine" && item.assignee===current.id) ||
          (filter==="overdue" && item.status==="open" && !!item.due && item.due<today);
        collect({assignee:item.name,status,due:due ?? "No due date"},
          {label:item.title,detail:[item.name,status,item.due ?? "No due date"].join(" · "),
            href:teamActionHref(id,item.id),values:count},matches,due);
      }
      break;
    }
    case "expenses": {
      const id=source.department!.id;
      const report=reportExpenses(current,id,month);
      period=report.period;
      note=report.period+" · "+(report.signed ? "Budget at close" : "Latest approved budget")+
        ". Variance is actual less budget. A dash means unavailable. Budgets sum recorded lines.";
      href="/finance/"+id+"?view=reports&report=dashboard&period="+report.period;
      const centres=picks.find(p=>p.field==="centre")?.values;
      if (centres?.length===1) {
        const selected=report.lines.find(line=>line.centre===centres[0]);
        if (selected) href+="&center="+encodeURIComponent(selected.centerCode);
      }
      if (report.missing) warning="Classify all posting and budget accounts in Financial reports to see this month.";
      else if (!report.posted) warning="No postings this month. Actuals and variances are unavailable.";
      for (const item of report.lines) {
        const [,budget,variance]=item.values;
        collect(item,{label:item.account,detail:item.centre,href:item.href,values:item.values},
          filter==="all" || (filter==="over" && (variance??0)>0) || (filter==="under" && (variance??0)<0) ||
          (filter==="unbudgeted" && budget===null));
      }
      break;
    }
  }
  const choices=[...options].map(([field,values])=>({field,values:[...values].sort((a,b)=>a.localeCompare(b))}));
  return {definition,lines,note,warning,href,choices,period};
}

function totals(lines:Line[],finance:boolean) {
  if (!finance) return [lines.length];
  return [0,1,2].map(index=>{
    let sum:number|null=null;
    for (const line of lines) {
      const value=line.values[index];
      if (value===null) {
        if (index===2) return null;
      } else {
        sum=(sum??0)+value;
        if (!Number.isSafeInteger(sum)) throw new WorkflowError("Choose a narrower scope for this report.");
      }
    }
    return sum;
  });
}

function groupedReport(actor:Actor,raw:unknown,tool:ReportTool="builder") {
  const {definition,lines,...context}=data(actor,raw,tool);
  const buckets=new Map<string,Line[]>();
  for (const line of lines) {
    if (!buckets.has(line.group)) buckets.set(line.group,[]);
    buckets.get(line.group)!.push(line);
  }
  const finance=definition.measure!=="count";
  const columns=finance ? ["Actual","Budget","Variance"] : ["Count"];
  const index=columns.indexOf(fieldNames[definition.measure]);
  const {minimum,maximum,limit}=definition.constraints;
  const units=(n:number)=>finance ? Math.round(n*100) : n;
  const matching=[...buckets].map(([name,items])=>({name,values:totals(items,finance),count:items.length}));
  const rows=matching.filter(row=>{
    const value=row.values[index];
    if (value===null) return minimum===null && maximum===null && (limit===null || definition.sort==="name");
    return (minimum===null || value>=units(minimum)) && (maximum===null || value<=units(maximum));
  });
  rows.sort((a,b)=>{
    const x=a.values[index],y=b.values[index];
    if (definition.sort==="name" || x===y) return a.name.localeCompare(b.name);
    if (x===null) return 1;
    if (y===null) return -1;
    return definition.sort==="highest" ? y-x : x-y;
  });
  const visible=rows.slice(0,limit ?? rows.length);
  return {...context,definition,rows:visible,index,columns,buckets};
}

export function previewReport(actor:Actor,raw:unknown,tool:ReportTool="builder") {
  const {buckets,...report}=groupedReport(actor,raw,tool);
  const included=report.rows.flatMap(row=>buckets.get(row.name)!);
  return {...report,totals:totals(included,report.definition.measure!=="count"),at:new Date().toISOString()};
}
export type ReportResult=ReturnType<typeof previewReport>;

export function drillReport(actor:Actor,raw:unknown,tool:ReportTool="builder") {
  const parsed=drillInput.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the group and try again.");
  const {definition,group,offset}=parsed.data;
  const {rows,buckets}=groupedReport(actor,definition,tool);
  const items=rows.some(row=>row.name===group) ? buckets.get(group)! : [];
  return {group,total:items.length,offset,items:items.slice(offset,offset+25)};
}
