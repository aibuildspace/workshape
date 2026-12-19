import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { installFinance, financeObjectCatalog, importLedger } from "../src/lib/finance";
import { financialReport, publishDashboard } from "../src/lib/finance-reports";
import { defaultLayout } from "../src/lib/finance-dashboard-fields";
import { suggestDashboard } from "../src/lib/ai-finance-dashboard";
import { departmentLibraryLinks } from "../src/lib/department-library";
import { setDepartmentTool } from "../src/lib/module-setup";
import { exportFinancialReport } from "../src/lib/finance-report-export";

process.env.WORKSHAPE_DB = ":memory:";
function account(name:string,role:"employee"|"function_owner"="employee") {
  const email = name+"@example.invalid";
  createAccount({name,role,email,password:"Synthetic dashboard password 2026"});
  return accountByEmail(email)!;
}
const query = {report:"dashboard",start:"2026-11",period:"2026-11"};

test("Dashboard layouts are versioned per department and unavailable through removed tools",async()=>{
  const owner=account("Layout-owner","function_owner"), admin=account("Layout-admin"), member=account("Layout-member");
  const outsider=account("Layout-outsider");
  const {id}=createDomain(owner,"Executive reporting"), other=createDomain(owner,"Other finance");
  installFinance(owner,id);
  installFinance(owner,other.id);
  setDomainMember(owner,id,admin.id,"admin");
  setDomainMember(owner,id,member.id,"user");
  const request={revision:0,layout:{...defaultLayout,title:"Monthly review",grouping:"category"}};
  const forged={...outsider,role:owner.role};
  assert.equal(financeObjectCatalog(forged).length,0);
  assert.equal(departmentLibraryLinks(member,id).get("object:finance-dashboard"),"/finance/"+id+"?view=reports&report=dashboard");
  assert.throws(()=>financialReport(forged,id,query),/unavailable/);
  assert.throws(()=>publishDashboard(forged,id,request),/unavailable/);
  assert.throws(()=>publishDashboard(admin,other.id,request),/unavailable/);
  assert.throws(()=>publishDashboard(member,id,request),/unavailable/);
  for (const value of [{blocks:[]},{blocks:["drivers","drivers"]},{blocks:["html"]},{title:"<img>"},{query:"select"},{months:"99"}])
    assert.throws(()=>publishDashboard(admin,id,{...request,layout:{...request.layout,...value}}),/title/);
  assert.equal(publishDashboard(admin,id,request),1);
  assert.throws(()=>publishDashboard(admin,id,request),/changed/);
  assert.equal(financialReport(member,id,query).breakdown,"category");
  assert.match(financeObjectCatalog(member).find(o=>o.id==="finance-dashboard")!.description,/Monthly review/);
  assert.equal(financialReport(owner,other.id,query).page?.revision,0);
  assert.equal(publishDashboard(admin,id,{revision:1,layout:defaultLayout}),2);
  assert.equal(financialReport(admin,id,query).page?.previous[0].layout.title,"Monthly review");
  assert.deepEqual(financialReport(member,id,query).page?.previous,[]);
  const toggle=(installed:boolean)=>setDepartmentTool(owner,{domainId:id,templateId:"finance-suite",installed});
  toggle(false);
  assert.equal(financeObjectCatalog(member).length,0);
  assert.throws(()=>financialReport(member,id,query),/unavailable/);
  assert.throws(()=>publishDashboard(admin,id,{...request,revision:2}),/unavailable/);
  await assert.rejects(exportFinancialReport(member,id,query,"xlsx"),/unavailable/);
  toggle(true);
  assert.equal(financialReport(admin,id,query).page?.revision,2);
});

test("AI sees only the layout and instructions, cannot publish, and rechecks authority after generation",async t=>{
  const owner=account("AI-owner","function_owner"), admin=account("AI-admin"), member=account("AI-reader");
  const {id}=createDomain(owner,"Private finance department");
  installFinance(owner,id);
  setDomainMember(owner,id,admin.id,"admin");
  setDomainMember(owner,id,member.id,"user");
  importLedger(admin,id,"private.csv","journal,period,account,cost_center,description,debit,credit\n"+
    "REF88,2026-11,STEALTH,PERSONAL,Confidential expense,789.12,0\nREF88,2026-11,BANK,PERSONAL,Settlement,0,789.12");
  const previous=process.env.OPENAI_API_KEY;
  t.after(()=>{if (previous===undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY=previous;});
  delete process.env.OPENAI_API_KEY;
  const request={instruction:"Lead with largest variances",revision:0,layout:defaultLayout};
  const run=(actor=admin)=>suggestDashboard(actor,id,request,AbortSignal.timeout(5000));
  await assert.rejects(run(),/not configured/);
  process.env.OPENAI_API_KEY="synthetic-layout-provider";
  const proposed={...defaultLayout,blocks:["drivers","summary","trend"]};
  let answer={status:"proposed",message:"",layout:proposed};
  let revoke=false,body="";
  const mock=t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    body=String(init.body);
    if (revoke) setDomainMember(owner,id,admin.id,null);
    return Response.json({id:"fixture-response",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"fixture-message",type:"message",role:"assistant",status:"completed",
        content:[{type:"output_text",text:JSON.stringify(answer),annotations:[]}]}],
      usage:{input_tokens:20,output_tokens:40,total_tokens:60}});
  });
  await assert.rejects(run(member),/unavailable/);
  assert.equal(mock.mock.callCount(),0);
  assert.deepEqual((await run()).layout,proposed);
  assert.ok(body.includes(request.instruction));
  assert.doesNotMatch(body,/STEALTH|PERSONAL|REF88|Confidential expense|78912|Private finance department/);
  answer={...answer,status:"clarify",message:"Which section?"};
  assert.equal((await run()).question,"Which section?");
  answer={status:"proposed",message:"",layout:{...proposed,blocks:["summary","summary"]}};
  await assert.rejects(run(),/unsupported/);
  answer.layout=proposed;
  revoke=true;
  await assert.rejects(run(),/unavailable/);
  assert.equal(financialReport(member,id,query).page?.revision,0);
  assert.doesNotMatch(JSON.stringify(db().prepare("SELECT * FROM ai_activities").all()),/Lead with largest variances/);
});
