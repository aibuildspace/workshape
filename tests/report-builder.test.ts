import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { suggestReport } from "../src/lib/ai-report-builder";
import { db } from "../src/lib/db";
import { approveFinanceVersion, createFinanceVersion, importLedger, installFinance, submitFinanceVersion } from "../src/lib/finance";
import { saveReportingAccounts } from "../src/lib/finance-reports";
import { setDepartmentTool } from "../src/lib/module-setup";
import { availableReportSources, changePublication, listReports, openReport, saveReport } from "../src/lib/report-builder";
import { drillReport, previewReport } from "../src/lib/report-data";
import { initialDefinition } from "../src/lib/report-fields";
import { reportBuilderEnabled, setReportBuilderEnabled } from "../src/lib/report-settings";
import { createTeamAction } from "../src/lib/team-tools";
import { toolDirectory } from "../src/lib/tool-directory";
import { createDomain, saveDefinition, setDomainMember, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB=":memory:";
function person(name:string,role:Role="employee",managerEmail?:string) {
  const email=name+"@reports.invalid";
  createAccount({name,email,role,managerEmail,password:"Synthetic builder password 2026"});
  return accountByEmail(email)!;
}
const owner=person("Owner","function_owner"),admin=person("Administrator"),member=person("Member"), outsider=person("Outsider");
const forged={...outsider,role:owner.role};

test("enterprise tool defaults on, preserves private versions and blocks direct use when off",async()=>{
  assert.equal(reportBuilderEnabled(),true);
  const tools=()=>toolDirectory(member).filter(t=>t.id==="report-builder");
  assert.equal(tools().length,1);
  const definition=initialDefinition(availableReportSources(member)[0]);
  const id=saveReport(member,{current:null,definition});
  for (const display of ["bars","columns","line","donut","table"])
    assert.equal(previewReport(member,{...definition,display}).definition.display,display);
  assert.throws(()=>saveReport(member,{current:null,definition:{...definition,display:"compare"}}),/chart/);
  assert.throws(()=>previewReport(member,{...definition,display:"html"}),/fields/);
  assert.equal(listReports(owner).length,0);
  assert.throws(()=>openReport(owner,id),/unavailable/);
  assert.throws(()=>changePublication(member,{id,revision:1,publish:true}),/unavailable/);
  assert.throws(()=>setReportBuilderEnabled(forged,false),/owner/);
  assert.doesNotMatch(JSON.stringify(drillReport(owner,{definition,group:"No department",offset:0})),/@reports/);
  setReportBuilderEnabled(owner,false);
  try {
    assert.equal(tools().length,0);
    assert.deepEqual(listReports(member),[]);
    assert.throws(()=>openReport(member,id),/unavailable/);
    assert.throws(()=>previewReport(member,definition),/unavailable/);
    assert.throws(()=>drillReport(member,{definition,group:"test",offset:0}),/unavailable/);
    assert.throws(()=>saveReport(member,{definition,current:null}),/unavailable/);
    await assert.rejects(suggestReport(member,{definition,instruction:"Headcount"},AbortSignal.timeout(3000)),/unavailable/);
  } finally { setReportBuilderEnabled(owner,true); }
  assert.equal(openReport(member,id).version,1);
});

test("published case reports resolve the viewer's cases each time without answers or notes",()=>{
  const manager=person("Manager","manager"),worker=person("Worker","employee",manager.email);
  const form=saveDefinition(owner,{id:null,revision:0,ownerId:owner.id,hrReviewerId:"",questions:[],
    draft:{name:"Leave review",purpose:"Test case reporting.",escalation:null,
      fields:[{key:"details",label:"Details",type:"text",required:true,options:[]}] }},true);
  const definition={...initialDefinition(availableReportSources(owner)[1]),group:"process"};
  const id=saveReport(owner,{current:null,definition});
  changePublication(owner,{id,revision:1,publish:true});
  const read=(user:typeof owner)=>previewReport(user,openReport(user,id).definition);
  assert.deepEqual(read(manager).totals,[0]);
  const item=submitRequest(worker,{processId:form.id,version:1,answers:{details:"Confidential answer"},requestKey:randomUUID()});
  assert.deepEqual(read(manager).totals,[1]);
  assert.deepEqual(read(worker).totals,[1]);
  assert.deepEqual(read(owner).totals,[0]);
  assert.deepEqual(read(outsider).totals,[0]);
  const drill=(user:typeof owner)=>drillReport(user,{definition,group:"Leave review",offset:0});
  assert.equal(drill(worker).items[0].href,"/cases/"+item.id);
  assert.doesNotMatch(JSON.stringify(drill(manager)),/Confidential answer/);
  assert.equal(drill(outsider).total,0);
  assert.deepEqual(read(outsider).choices.flatMap(choice=>choice.values),[]);
  const personal={...definition,constraints:{...definition.constraints,picks:[{field:"process",values:["Leave review"]}]}};
  const privateId=saveReport(owner,{current:null,definition:personal});
  assert.throws(()=>changePublication(owner,{id:privateId,revision:1,publish:true}),/request form filter/);
  assert.throws(()=>openReport(outsider,privateId),/unavailable/);
});

test("department publications keep drafts separate, recheck installed tools and reject stale or forged actions",()=>{
  const domain=createDomain(owner,"Reporting ops").id;
  const install=(installed:boolean)=>setDepartmentTool(owner,{domainId:domain,templateId:"action-tracker",installed});
  install(true);
  setDomainMember(owner,domain,admin.id,"admin");
  setDomainMember(owner,domain,member.id,"user");
  const definition=initialDefinition(availableReportSources(admin).find(s=>s.kind==="actions")!);
  const id=saveReport(admin,{definition,current:null});
  assert.throws(()=>openReport(member,id),/unavailable/);
  changePublication(admin,{id,revision:1,publish:true});
  const action={title:"Confirm invoices",assigneeId:member.id,dueDate:"2020-01-01",details:"Hidden detail"};
  createTeamAction(admin,domain,action);
  const input={definition,group:member.name,offset:0};
  assert.equal(drillReport(member,input).total,1);
  assert.doesNotMatch(JSON.stringify(drillReport(member,input)),/Hidden detail/);
  const next={...definition,filter:"overdue",title:"Past due"};
  const update={definition:next,current:{id,revision:2}};
  assert.throws(()=>saveReport(member,update),/unavailable/);
  saveReport(admin,update);
  assert.throws(()=>saveReport(admin,update),/changed/);
  assert.equal(openReport(member,id).definition.title,definition.title);
  assert.equal(openReport(admin,id).definition.title,next.title);
  assert.throws(()=>changePublication(member,{id,revision:3,publish:true}),/unavailable/);
  assert.throws(()=>changePublication(admin,{id,revision:2,publish:true}),/changed/);
  changePublication(admin,{id,revision:3,publish:true});
  assert.equal(openReport(member,id).definition.title,next.title);
  assert.equal(listReports(forged).some(r=>r.id===id),false);
  assert.throws(()=>openReport(forged,id),/unavailable/);
  assert.throws(()=>previewReport(forged,definition),/unavailable/);
  assert.throws(()=>drillReport(forged,input),/unavailable/);
  install(false);
  assert.throws(()=>openReport(member,id),/unavailable/);
  assert.throws(()=>changePublication(admin,{id,revision:4,publish:false}),/unavailable/);
  install(true);
  changePublication(owner,{id,revision:4,publish:false});
  assert.throws(()=>openReport(member,id),/unavailable/);
  assert.equal(openReport(admin,id).version,2);
  assert.deepEqual(db().prepare("SELECT action FROM report_events WHERE report_id=? ORDER BY revision")
    .all(id).map(r=>r.action),["saved","published","saved","published","withdrawn"]);
});

test("Finance uses posted months and approved budgets and never computes partial variance",()=>{
  const domain=createDomain(owner,"Reporting finance").id;
  installFinance(owner,domain);
  setDomainMember(owner,domain,member.id,"user");
  const definition=initialDefinition(availableReportSources(member).find(s=>s.kind==="expenses")!);
  const header="journal,period,account,cost_center,description,debit,credit\n";
  importLedger(owner,domain,"sample.csv",header+"A,2026-10,Travel,OPS,Trip,100,0\nA,2026-10,Bank,OPS,Payment,0,100");
  const budget=createFinanceVersion(owner,domain,"budget","Approved plan","period,account,cost_center,amount\n2026-10,Travel,OPS,75");
  submitFinanceVersion(owner,domain,budget.id);approveFinanceVersion(owner,domain,budget.id);
  assert.match(previewReport(member,definition).warning,/Classify/);
  saveReportingAccounts(owner,domain,{revision:0,changes:["Travel","Bank"].map(account=>({
    account,label:"",category:account==="Bank"?"cash":"expense",group:"",subgroup:"",activity:"",
  }))});
  assert.deepEqual(previewReport(member,definition).totals,[10000,7500,2500]);
  importLedger(owner,domain,"more.csv",header+"B,2026-10,Travel,IT,Trip,50,0\nB,2026-10,Bank,IT,Payment,0,50");
  assert.deepEqual(previewReport(member,definition).totals,[15000,7500,null]);
  assert.throws(()=>previewReport(member,{...definition,display:"donut"}),/chart/);
  const report=saveReport(member,{current:null,definition:{...definition,display:"compare"}});
  assert.equal(openReport(member,report).definition.display,"compare");
  assert.deepEqual(previewReport(member,openReport(member,report).definition).totals,[15000,7500,null]);
  assert.equal(previewReport(member,{...definition,filter:"over"}).rows.length,1);
  assert.throws(()=>previewReport(forged,definition),/unavailable/);
  assert.throws(()=>previewReport(member,{...definition,group:"jobTitle"}),/supported/);
  assert.throws(()=>previewReport(member,{...definition,sql:"SELECT *"}),/fields/);
});

test("AI receives settings only, fails closed, clarifies and rechecks permissions without saving",async t=>{
  const domain=createDomain(owner,"Restricted cost department").id;
  installFinance(owner,domain);
  setDomainMember(owner,domain,admin.id,"admin");
  const definition=initialDefinition(availableReportSources(admin).find(s=>s.kind==="expenses")!);
  const {source,...design}=definition;
  const ask=()=>suggestReport(admin,{definition,instruction:"Show expenses by category"},AbortSignal.timeout(5000));
  const key=process.env.OPENAI_API_KEY;
  t.after(()=>{ if (key) process.env.OPENAI_API_KEY=key; else delete process.env.OPENAI_API_KEY; });
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(ask(),/not configured/);
  process.env.OPENAI_API_KEY="synthetic";
  let body="",revoke=false;
  let output={status:"proposed",question:"",design:{...design,group:"category",display:"compare"}};
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    body=String(init.body);
    if (revoke) setDomainMember(owner,domain,admin.id,null);
    return Response.json({id:"fixture-response",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"fixture-message",type:"message",role:"assistant",status:"completed",
        content:[{type:"output_text",text:JSON.stringify(output),annotations:[]}]}],
      usage:{input_tokens:20,output_tokens:40,total_tokens:60}});
  });
  const before=listReports(admin);
  assert.deepEqual((await ask()).definition,{...design,source,group:"category",display:"compare"});
  assert.ok(!body.includes(domain) && !body.includes("Restricted cost department"));
  assert.deepEqual(listReports(admin),before);
  const manual={...definition,constraints:{...definition.constraints,picks:[{field:"centre",values:["Sensitive cost code"]}]}};
  const answer=await suggestReport(admin,{definition:manual,instruction:"Use category groups"},AbortSignal.timeout(5000));
  assert.deepEqual(answer.definition?.constraints.picks,manual.constraints.picks);
  assert.doesNotMatch(body,/Sensitive cost code/);
  output.design.display="donut";
  await assert.rejects(ask(),/chart/);
  output.design.display="compare";
  output={...output,status:"clarify",question:"Which month?"};
  assert.equal((await ask()).question,"Which month?");
  output={...output,status:"proposed",design:{...design,group:"jobTitle"}};
  await assert.rejects(ask(),/supported/);
  output.design.group="account";
  revoke=true;
  await assert.rejects(ask(),/unavailable/);
  assert.doesNotMatch(JSON.stringify(db().prepare("SELECT * FROM ai_activities").all()),/Show expenses by category/);
});

test("report filters compose by field and month before sorting, limiting, totals and drill-down",()=>{
  const domain=createDomain(owner,"Filtered actions").id;
  setDepartmentTool(owner,{domainId:domain,templateId:"action-tracker",installed:true});
  setDomainMember(owner,domain,member.id,"user");
  setDomainMember(owner,domain,admin.id,"admin");
  const source=availableReportSources(member).find(s=>s.department?.id===domain)!;
  const original=initialDefinition(source);
  const {constraints,...legacy}=original;
  assert.deepEqual(previewReport(member,legacy).definition,original);
  for (const [i,dueDate] of ["2026-01-01","2026-02-20","2026-02-21","2026-03-01",null,"2026-02-01"].entries())
    createTeamAction(admin,domain,{title:"Follow up "+i,details:"",dueDate,assigneeId:i===5 ? admin.id : member.id});
  const picks=[{field:"assignee",values:[member.name]},{field:"status",values:["Open"]}];
  const definition={...original,display:"area",group:"due",constraints:{...constraints,picks,from:"2026-02",through:"2026-03",limit:1}};
  const result=previewReport(member,definition);
  assert.deepEqual(result.totals,[2]);
  assert.deepEqual(result.rows.map(r=>r.name),["2026-02"]);
  assert.equal(drillReport(member,{definition,group:"2026-02",offset:0}).total,2);
  assert.equal(drillReport(member,{definition,group:"2026-03",offset:0}).total,0);
  assert.deepEqual(previewReport(member,{...definition,sort:"lowest"}).totals,[1]);
  assert.deepEqual(previewReport(member,{...original,filter:"undated"}).totals,[1]);
  assert.deepEqual(previewReport(member,{...original,filter:"mine"}).totals,[5]);
  assert.deepEqual(previewReport(admin,{...original,filter:"mine"}).totals,[1]);
  for (const display of ["dots","area","pie","treemap"])
    assert.deepEqual(previewReport(member,{...definition,display}).totals,[2]);
  for (const display of ["combo","scatter"]) assert.throws(()=>previewReport(member,{...definition,display}),/chart/);
  for (const invalid of [{from:"2026-04"},{limit:0},{limit:1.5},{minimum:-1},{maximum:0.5},{minimum:3,maximum:1},
    {picks:[...picks,picks[0]]},{picks:[{field:"centre",values:["OPS"]}]},{picks:[{field:"details",values:["Hidden"]}]}]) {
    const bad={...definition,constraints:{...definition.constraints,...invalid}};
    assert.throws(()=>previewReport(member,bad));
    assert.throws(()=>saveReport(member,{current:null,definition:bad}));
  }
  assert.throws(()=>previewReport(forged,definition),/unavailable/);
  const id=saveReport(admin,{current:null,definition});
  changePublication(admin,{id,revision:1,publish:true});
  assert.deepEqual(openReport(member,id).definition,definition);
  setDomainMember(owner,domain,member.id,null);
  assert.throws(()=>drillReport(member,{definition,group:"2026-02",offset:0}),/unavailable/);
});

test("currency bounds use units, intersect multi-select filters and exclude unavailable variances",()=>{
  const domain=createDomain(owner,"Scope by amount").id;
  installFinance(owner,domain);
  const definition=initialDefinition(availableReportSources(owner).find(s=>s.department?.id===domain && s.kind==="expenses")!);
  const data=[["OPS","120.25"],["IT","50.00"],["HR","30.75"],["CS","10"]];
  importLedger(owner,domain,"filtered.csv",["journal,period,account,cost_center,description,debit,credit",
    ...data.flatMap(([centre,value])=>[centre+",2026-11,Travel,"+centre+",Trip,"+value+",0",
      centre+",2026-11,Cash,"+centre+",Pay,0,"+value])].join("\n"));
  const budget=createFinanceVersion(owner,domain,"budget","Plan","period,account,cost_center,amount\n2026-11,Travel,OPS,110\n2026-11,Travel,IT,75\n2026-11,Travel,HR,25");
  submitFinanceVersion(owner,domain,budget.id);approveFinanceVersion(owner,domain,budget.id);
  saveReportingAccounts(owner,domain,{revision:0,changes:["Cash","Travel"].map(account=>({
    account,label:"",category:account==="Cash"?"cash":"expense",group:"",subgroup:"",activity:"",
  }))});
  const constraints={...definition.constraints,minimum:-25,maximum:10.25,picks:[
    {field:"centre",values:["IT","OPS","CS"]},{field:"account",values:["Travel"]}]};
  const filtered={...definition,measure:"variance",constraints};
  for (const display of ["combo","scatter","dots","area"]) {
    const result=previewReport(owner,{...filtered,display});
    assert.deepEqual(result.totals,[17025,18500,-1475]);
    assert.deepEqual(result.rows.map(row=>row.name),["OPS","IT"]);
  }
  assert.equal(drillReport(owner,{definition:filtered,group:"CS",offset:0}).total,0);
  assert.throws(()=>previewReport(owner,{...filtered,constraints:{...constraints,minimum:1.001}}),/decimal/);
  assert.throws(()=>previewReport(owner,{...filtered,constraints:{...constraints,through:"2026-11"}}),/range/);
});
