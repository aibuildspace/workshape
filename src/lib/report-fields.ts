import { z } from "zod";

export const reportSources = {
  people: {
    name:"Employee list", title:"Headcount by department",
    groups:["department","jobTitle","level"], filters:["all","managers","staff"], measures:["count"],
    example:"Compare headcount by job title, largest first.",
  },
  cases: {
    name:"My cases", title:"Cases by status",
    groups:["status","process","updated"], filters:["all","requested","assigned"], measures:["count"],
    example:"List cases awaiting my action by process in a table.",
  },
  actions: {
    name:"Action tracker", title:"Actions by assignee",
    groups:["assignee","status","due"], filters:["all","open","overdue","done","undated","mine"], measures:["count"],
    example:"Show overdue actions by assignee, highest count first.",
  },
  expenses: {
    name:"Finance expenses", title:"Expenses by cost centre",
    groups:["centre","account","division","team","category"], filters:["all","over","under","unbudgeted"],
    measures:["actual","budget","variance"],
    example:"Compare actuals to budget by expense category for the latest month, sorted by variance.",
  },
} as const;
export const fieldNames = {
  department:"Department", jobTitle:"Job title", level:"Manager status", status:"Status",
  process:"Request form", updated:"Last updated month", assignee:"Assignee", due:"Due month",
  centre:"Cost centre", account:"Account", division:"Division", team:"Team", category:"Expense category",
  all:"All records", managers:"Managers only", staff:"Non-managers", mine:"Assigned to me", undated:"No due date", requested:"Submitted by me", assigned:"Awaiting my action",
  open:"Open", overdue:"Overdue", done:"Completed", over:"Over budget lines", under:"Under budget lines",
  unbudgeted:"Unbudgeted lines", count:"Count", actual:"Actual", budget:"Budget", variance:"Variance",
  bars:"Bar chart", columns:"Column chart", line:"Line chart", donut:"Doughnut", compare:"Actual vs budget",
  area:"Area chart", dots:"Dot plot", pie:"Pie chart", treemap:"Treemap", combo:"Columns + line", scatter:"Scatter plot",
  table:"Table", highest:"Highest first", lowest:"Lowest first", name:"Group name",
};
export type SourceKind = keyof typeof reportSources;
export type ReportSource = {key:string; kind:SourceKind; label:string; department?:{id:string;name:string}; canPublish:boolean};
const displays=["bars","columns","line","area","dots","pie","donut","treemap","compare","combo","scatter","table"] as const;
export function reportDisplays(kind:SourceKind) {
  return displays.filter(item=>kind==="expenses" ? !["pie","donut","treemap"].includes(item)
    : !["compare","combo","scatter"].includes(item));
}
const dimension=z.enum(["department","jobTitle","level","status","process","updated","assignee","due","centre","account","division","team","category"]);
const selection=z.strictObject({field:dimension,values:z.array(z.string())});
const constraints=z.strictObject({
  picks:z.array(selection), from:z.string(), through:z.string(),
  minimum:z.number().nullable(), maximum:z.number().nullable(), limit:z.number().nullable(),
});
export const noConstraints: z.infer<typeof constraints>={picks:[],from:"",through:"",minimum:null,maximum:null,limit:null};
const optionalMonth=z.string().regex(/^$|^\d{4}-(0[1-9]|1[0-2])$/);
const bound=z.number().min(-9e13).max(9e13).nullable();
const validatedConstraints=constraints.extend({
  picks:z.array(selection.extend({values:z.array(z.string().min(1).max(500)).min(1).max(50)})).max(5),
  from:optionalMonth,through:optionalMonth,minimum:bound,maximum:bound,
  limit:z.number().int().min(1).max(1000).nullable(),
});
export const designFields = z.strictObject({
  title:z.string(),group:dimension,constraints,
  filter:z.enum(["all","managers","staff","undated","mine","requested","assigned","open","overdue","done","over","under","unbudgeted"]),
  measure:z.enum(["count","actual","budget","variance"]),
  display:z.enum(displays), sort:z.enum(["highest","lowest","name"]), month:z.string(),
});
export const reportDefinition = designFields.extend({
  source:z.string().min(1).max(80),
  title:z.string().trim().min(1).max(100).regex(/^[^<>\u0000-\u001f]+$/),
  month:optionalMonth,constraints:validatedConstraints.default(noConstraints),
});
export type ReportDefinition = z.infer<typeof reportDefinition>;
export function initialDefinition(source:Pick<ReportSource,"key"|"kind">):ReportDefinition {
  const spec=reportSources[source.kind];
  return {source:source.key,title:spec.title,group:spec.groups[0],filter:"all",measure:spec.measures[0],
    display:"bars",sort:"highest",month:"",constraints:noConstraints};
}
export const requestReport = z.strictObject({
  instruction:z.string().trim().min(1).max(800), definition:reportDefinition,
});
export const existingReport = z.strictObject({id:z.uuid(), revision:z.number().int().positive()});
export const saveReportInput = z.strictObject({current:existingReport.nullable(),definition:reportDefinition});
export const publishReportInput = existingReport.extend({publish:z.boolean()});
export const drillInput = z.strictObject({definition:reportDefinition,group:z.string().max(500),offset:z.number().int().nonnegative()});
export const reportPath="/tools/report-builder";
export function reportHref(id:string) { return reportPath+"?report="+id; }
