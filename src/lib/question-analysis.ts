import type { ReportResult } from "./report-data";
import { fieldNames, reportSources, type ReportDefinition, type SourceKind } from "./report-fields";

const money = new Intl.NumberFormat("en-AU",{minimumFractionDigits:2,maximumFractionDigits:2});
const counts = new Intl.NumberFormat("en-AU");
const amount = (cents:number)=>money.format(cents/100);

const share=(value:number,total:number)=>(value/total).toLocaleString("en-AU",{style:"percent",maximumFractionDigits:1});
type Row=ReportResult["rows"][number];
type Finding={headline:string;detail:string;row?:Row;metric:number};

// Every claim points either to the visible total or to a row that can be drilled into.
export function answerSummary(data:ReportResult,kind:SourceKind):Finding|null {
  const {rows,definition:d,totals,index}=data;
  if (!rows.length) return null;
  const shown=d.constraints.limit!==null || d.constraints.minimum!==null || d.constraints.maximum!==null ? " in the groups shown" : "";
  const plurals:Partial<Record<ReportDefinition["group"],string>>={department:"departments",jobTitle:"job titles",level:"groups",process:"request forms",
    status:"statuses",updated:"months",due:"due date groups",assignee:"assignees"};
  if (kind==="expenses") {
    const [actual,budget,variance]=totals;
    const comparison=["compare","combo","scatter"].includes(d.display) || d.measure==="variance";
    if (actual===null) return {headline:"Actual spending is unavailable for this selection.",detail:"",metric:0};
    if (variance===null || budget===null) return {headline:"Actual spending"+shown+" was "+amount(actual)+".",
      detail:"A complete budget comparison is unavailable. A missing budget does not count as zero.",metric:0};
    const direction=variance>0 ? "over" : "under";
    const ratio=budget>0 ? " ("+share(Math.abs(variance),budget)+")" : "";
    const delta=variance===0 ? "matched the budget of "+amount(budget) :
      "was "+amount(Math.abs(variance))+ratio+" "+direction+" budget";
    const headline=comparison ? "Spending"+shown+" "+delta+"." :
      (index===1 ? "The recorded budget" : "Actual spending")+shown+" was "+amount(totals[index]!)+".";
    const basis=comparison ? "Actuals were "+amount(actual)+" against a budget of "+amount(budget)+"." : "Spending "+delta+".";
    const metric=comparison ? 2 : index;
    const rank=(row:Row)=>metric===2 && variance<0 ? -row.values[metric]! : row.values[metric]!;
    const ordered=rows.slice().sort((a,b)=>rank(b)-rank(a));
    const first=ordered[0];
    if (rows.length===1) return {headline,detail:first.name+" · "+basis,row:first,metric};
    if (rank(first)===rank(ordered[1]) || (comparison && variance===0 && rank(first)===0))
      return {headline,detail:basis,metric};
    if (!comparison) return {headline,detail:first.name+" had the highest "+(index===1 ? "budget" : "spending")+
      " at "+amount(first.values[index]!)+".",row:first,metric};
    const value=first.values[2]!;
    const side=value>0 ? "over" : "under";
    const sameDirection=variance!==0 && rows.every(row=>row.values[2]===0 || Math.sign(row.values[2]!)===Math.sign(variance));
    const detail=sameDirection ?
      first.name+" accounted for "+share(value,variance)+" of the "+(value>0 ? "overspend" : "underspend")+
      " ("+amount(Math.abs(value))+"). It recorded "+amount(first.values[0]!)+" against a budget of "+amount(first.values[1]!)+"." :
      first.name+" was "+amount(Math.abs(value))+" "+side+" budget, the largest "+
      (value>0 ? "overspend" : "underspend")+" in this breakdown. Actuals were "+amount(first.values[0]!)+" against "+amount(first.values[1]!)+".";

    return {headline,detail,row:first,metric};
  }
  const total=totals[index]!;
  const unit=kind==="people" ? total===1 ? "person" : "people" : kind==="cases" ? total===1 ? "case" : "cases" : total===1 ? "action" : "actions";
  const summary=counts.format(total)+" "+unit+shown;
  if (rows.length===1) return {headline:rows[0].name+" · "+summary+".",detail:"",row:rows[0],metric:index};
  const headline=summary+" across "+counts.format(rows.length)+" "+(plurals[d.group] ?? "groups")+".";
  const target=d.group==="level" ? "Manager" : kind==="actions" && d.group==="status" ? "Completed" : null;
  const ranked=rows.slice().sort((a,b)=>d.sort==="lowest" ? a.count-b.count : b.count-a.count);
  const focus=rows.find(row=>row.name===target);
  const row=focus ?? ranked[0];
  if (!focus && row.count===ranked[1].count) return {headline,detail:"Several groups share the "+
    (d.sort==="lowest" ? "lowest" : "highest")+" count of "+counts.format(row.count)+".",metric:index};
  return {headline,detail:row.name+" accounts for "+counts.format(row.count)+" of "+counts.format(total)+
    " ("+share(row.count,total)+").",row,metric:index};
}

export function questionScope(data:ReportResult,compact=false) {
  const {constraints,filter,measure,sort}=data.definition;
  const {from,through,minimum,maximum,picks,limit}=constraints;
  return [data.period,(!compact || filter!=="all") && fieldNames[filter],...picks.map(p=>fieldNames[p.field]+" · "+p.values.join(", ")),
    from && "From "+from,through && "Through "+through,
    minimum!==null && fieldNames[measure]+" ≥ "+minimum,maximum!==null && fieldNames[measure]+" ≤ "+maximum,
    limit && (sort==="highest" ? "Top " : sort==="lowest" ? "Bottom " : "First ")+limit].filter(Boolean).join(" · ");
}

export type DataStep={question:string;definition:ReportDefinition;quick:boolean};

export function nextQuestions(data:ReportResult,kind:SourceKind):DataStep[] {
  const {definition:d,rows}=data;
  const next:DataStep[]=[];
  const add=(question:string,change:Partial<ReportDefinition>)=>next.push({question,definition:{...d,...change},quick:true});
  const groups=reportSources[kind].groups;
  const group=groups.find(field=>field!==d.group)!;
  const name=fieldNames[group].toLowerCase();
  const {minimum,maximum,limit,picks}=d.constraints;
  const finding=answerSummary(data,kind);
  if (rows.length>1 && limit===null && minimum===null && maximum===null) {
    const first=finding?.row?.name ?? rows[0].name;
    const focus=[...picks.filter(item=>item.field!==d.group),{field:d.group,values:[first]}];
    const variance=kind==="expenses" && finding?.metric===2;
    add(variance ? "Which "+name+"s explain the gap for "+first+"?" : "How does "+first+" break down by "+name+"?",
      {group,constraints:{...d.constraints,picks:focus},...(variance ? {measure:"variance",display:"bars",sort:"highest"} : {})});
  }
  if (kind==="expenses" && data.totals[2]!=null && minimum===null && maximum===null && limit===null) {
    add(d.measure==="variance" ? "How do actuals compare with budget?" : "How much does each group contribute to the variance?",
      d.measure==="variance" ? {measure:"actual",display:"compare"} : {measure:"variance",display:"bars",sort:"highest"});
  }
  add("Group by "+name,{group});
  return next;
}
