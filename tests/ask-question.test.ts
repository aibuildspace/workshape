import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { assistantEnabled, setAssistantEnabled } from "../src/lib/assistant-settings";
import { answerQuestion, drillQuestion, questionCatalog, questionSources } from "../src/lib/ask-question";
import { setDepartmentTool } from "../src/lib/module-setup";
import { answerSummary, nextQuestions, questionScope } from "../src/lib/question-analysis";
import { analyseReport, analysisCatalog } from "../src/lib/assistant-analysis";
import { changePublication, listReports, saveReport } from "../src/lib/report-builder";
import { drillReport, previewReport } from "../src/lib/report-data";
import { initialDefinition } from "../src/lib/report-fields";
import { setReportBuilderEnabled } from "../src/lib/report-settings";
import { createTeamAction } from "../src/lib/team-tools";
import { toolDirectory } from "../src/lib/tool-directory";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB=":memory:";
function person(name:string, role:Role="employee") {
  const email=name+"@ask.invalid";
  createAccount({name,email,role,password:"Fictional password 2026"});
  return accountByEmail(email)!;
}
const owner=person("Owner","function_owner"),member=person("Member"),other=person("Outsider");
const forged={...other,role:owner.role};
const signal=()=>AbortSignal.timeout(5000);

test("assistant defaults on, independently of saved reports, and requires the actual function owner",async()=>{
  assert.equal(assistantEnabled(),true);
  const tools=()=>toolDirectory(member).filter(t=>t.id==="ask-a-question");
  assert.equal(tools().length,1);
  const definition=initialDefinition(questionSources(member)[0]);
  assert.throws(()=>setAssistantEnabled(forged,false),/owner/);
  setAssistantEnabled(owner,false);
  try {
    assert.equal(tools().length,0);
    assert.throws(()=>questionSources(member),/unavailable/);
    await assert.rejects(answerQuestion(member,{definition},signal()),/unavailable/);
    assert.throws(()=>drillReport(member,{definition,group:"No department",offset:0},"question"),/unavailable/);
    assert.equal(previewReport(member,definition).totals[0],3);
  } finally {setAssistantEnabled(owner,true);}
  setReportBuilderEnabled(owner,false);
  try {
    const answer=await answerQuestion(member,{definition},signal());
    assert.deepEqual(answer.result?.totals,[3]);
    assert.deepEqual(answer.result?.choices,[]);
    assert.throws(()=>saveReport(member,{definition,current:null}),/unavailable/);
    assert.equal(tools().length,1);
  } finally {setReportBuilderEnabled(owner,true);}
});

test("questions and drill-down recheck the source after membership is revoked",async()=>{
  const id=createDomain(owner,"Operations").id;
  setDepartmentTool(owner,{domainId:id,templateId:"action-tracker",installed:true});
  setDomainMember(owner,id,member.id,"admin");
  createTeamAction(member,id,{title:"Sensitive title",assigneeId:member.id,dueDate:"2020-01-01",details:"Sensitive details"});
  const definition=initialDefinition(questionSources(member).find(s=>s.kind==="actions")!);
  const run=(actor:typeof member)=>answerQuestion(actor,{definition},signal());
  assert.equal(questionSources(forged).some(s=>s.key===definition.source),false);
  await assert.rejects(run(forged),/unavailable/);
  const answer=await run(member);
  assert.deepEqual(answer.result?.totals,[1]);
  assert.doesNotMatch(JSON.stringify(answer),/Sensitive/);
  const drill=()=>drillReport(member,{definition,group:member.name,offset:0},"question");
  assert.equal(drill().items[0].label,"Sensitive title");
  setDomainMember(owner,id,member.id,null);
  await assert.rejects(run(member),/unavailable/);
  assert.throws(drill,/unavailable/);
});

test("question AI validates designs, handles unavailable providers and never saves or sends source rows",async t=>{
  const key=process.env.OPENAI_API_KEY;
  t.after(()=>{if (key) process.env.OPENAI_API_KEY=key; else delete process.env.OPENAI_API_KEY;setAssistantEnabled(owner,true);});
  delete process.env.OPENAI_API_KEY;
  const definition={...initialDefinition(questionSources(member)[0]),title:"Confidential workforce forecast"};
  const ask=()=>answerQuestion(member,{definition,instruction:"Headcount by department as a pie chart"},signal());
  await assert.rejects(ask(),/offline/);
  process.env.OPENAI_API_KEY="synthetic";
  const {source,...design}=definition;
  let status="proposed",display="pie",disable=false,body="",fail=false;
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    if (fail) return new Response("Provider unavailable",{status:503});
    body=String(init.body);
    if(disable) setAssistantEnabled(owner,false);
    const output={status,question:"Which grouping?",design:{...design,display}};
    return Response.json({id:"fixture-response",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"fixture-message",type:"message",role:"assistant",status:"completed",
        content:[{type:"output_text",text:JSON.stringify(output),annotations:[]}]}],
      usage:{input_tokens:20,output_tokens:40,total_tokens:60}});
  });
  const reply=await ask();
  assert.equal(reply.result?.definition.display,"pie");
  assert.deepEqual(reply.result?.totals,[3]);
  assert.doesNotMatch(body,/Outsider|No department|@ask.invalid|Confidential workforce forecast/);
  assert.deepEqual(listReports(member),[]);
  status="clarify";
  assert.equal((await ask()).clarify,"Which grouping?");
  status="proposed";display="combo";
  await assert.rejects(ask(),/chart/);
  fail=true;
  await assert.rejects(ask());
  assert.deepEqual((await answerQuestion(member,{definition},signal())).result?.totals,[3]);
  fail=false;
  display="bars";disable=true;
  await assert.rejects(ask(),/unavailable/);
});

test("summaries and follow-ups use only the displayed data and preserve scope",()=>{
  const definition=initialDefinition(questionSources(member)[0]);
  const result=previewReport(member,{...definition,filter:"staff"},"question");
  const data={...result,totals:[10],rows:[{name:"Operations",count:6,values:[6]},{name:"Sales",count:4,values:[4]}]};
  const finding=answerSummary(data,"people")!;
  assert.match(finding.headline,/10 people/);
  assert.match(finding.detail,/Operations.*6 .*60%/);
  assert.equal(finding.row,data.rows[0]);
  const [breakdown,regroup]=nextQuestions(data,"people");
  assert.equal(breakdown.definition.filter,"staff");
  assert.match(questionScope({...data,definition:breakdown.definition}),/Non-managers.*Department · Operations/);
  assert.equal(regroup.definition.group,"jobTitle");
  assert.deepEqual(regroup.definition.constraints,definition.constraints);
  assert.equal(answerSummary({...result,rows:[]},"people"),null);
  const expenses={...result,definition:{...result.definition,display:"combo" as const,measure:"actual" as const,group:"centre" as const},totals:[1400,1000,400],rows:[
    {name:"IT",count:1,values:[800,600,200]}, {name:"Sales",count:1,values:[600,400,200]}]};
  const tie=answerSummary(expenses,"expenses")!;
  assert.equal(tie.headline,"Spending was 4.00 (40%) over budget.");
  assert.equal(tie.row,undefined);
  const incomplete=answerSummary({...expenses,totals:[1400,600,null]},"expenses")!;
  assert.match(incomplete.headline,/14.00/);
  assert.match(incomplete.detail,/unavailable/);
  const variance={...expenses,totals:[1400,1200,200],rows:[{name:"IT",count:1,values:[800,900,-100]},{name:"Sales",count:1,values:[600,300,300]}]};
  assert.equal(answerSummary(variance,"expenses")?.row,variance.rows[1]);
  const follow=nextQuestions(variance,"expenses")[0];
  assert.deepEqual(follow.definition.constraints.picks,[{field:"centre",values:["Sales"]}]);
  assert.equal(follow.definition.measure,"variance");
});

test("saved report context resolves the viewer's version, checks the source and expires on withdrawal",async()=>{
  const definition={...initialDefinition(questionSources(owner)[0]),title:"Published staffing overview",group:"jobTitle",display:"table"};
  const id=saveReport(owner,{definition,current:null});
  const report={id,version:1};
  const ask=()=>answerQuestion(member,{report},signal());
  assert.equal(questionCatalog(member).reports.length,0);
  await assert.rejects(ask(),/unavailable/);
  changePublication(owner,{id,revision:1,publish:true});
  saveReport(owner,{definition:{...definition,title:"Private revision"},current:{id,revision:2}});
  assert.equal(questionCatalog(member).reports[0].title,definition.title);
  const answer=await ask();
  assert.equal(answer.origin?.title,definition.title);
  assert.equal(answer.result?.definition.group,"jobTitle");
  assert.equal(answer.result?.definition.display,"bars");
  const drill=()=>drillQuestion(member,{report,definition,group:answer.result!.rows[0].name,offset:0});
  assert.equal(drill().total,3);
  await assert.rejects(answerQuestion(member,{report:{id,version:2}},signal()),/unavailable/);
  await assert.rejects(answerQuestion(member,{report,definition:{...definition,source:"cases"}},signal()),/unavailable/);
  changePublication(owner,{id,revision:3,publish:false});
  await assert.rejects(ask(),/unavailable/);
  assert.throws(drill,/unavailable/);
});

test("the model requests a query and reviews masked facts, with local citations and a fresh permission check",async t=>{
  const key=process.env.OPENAI_API_KEY;
  t.after(()=>{if (key) process.env.OPENAI_API_KEY=key; else delete process.env.OPENAI_API_KEY;setAssistantEnabled(owner,true);});
  process.env.OPENAI_API_KEY="synthetic";
  const definition={...initialDefinition(questionSources(member)[0]),title:"Private saved report"};
  const {source,...design}=definition;
  const context={view:{definition}};
  const catalog=analysisCatalog(member,context);
  assert.doesNotMatch(JSON.stringify(catalog),/Private saved report/);
  const {aiModel}=await import("../src/lib/ai-provider");
  const {generateChatReply}=await import("../src/lib/ai-chat");
  const question="Where is our workforce concentrated?";
  const plan={source:"current" as const,design,useHighlight:false};
  const good={headline:"There are {total.count} people.",detail:"{g1.name} represents {g1.share} of headcount.",
    followUps:["How does the mix vary by title?"]};
  const responses:unknown[]=[{answer:"I’ll check.",analysis:plan,processIds:[],showWorkQueue:false,
    createProcessDescription:null,createMap:null,openLandscape:false,openAgentBuilderDomainId:null,openTemplateSetupDomainId:null,
    departmentRename:null,replyKind:"answer",clarification:null,conversationContext:null},good];
  const bodies:string[]=[];
  let revoke=false,changed=false,unavailable=false;
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    bodies.push(String(init.body));
    if(unavailable) return new Response("Provider unavailable",{status:503});
    if(changed) person("NewHire");
    if(revoke) setAssistantEnabled(owner,false);
    const output=responses.shift();
    return Response.json({id:"fixture-response",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"fixture-message",type:"message",role:"assistant",status:"completed",
        content:[{type:"output_text",text:JSON.stringify(output),annotations:[]}]}],
      usage:{input_tokens:20,output_tokens:40,total_tokens:60}});
  });
  const reply=await generateChatReply({model:aiModel("synthetic"),role:member.role,messages:[{role:"user",content:question}],
    workspace:{apps:[],departments:[],manageableDepartments:[]},guidance:null,analytics:catalog,signal:signal()});
  assert.ok("analysis" in reply && reply.analysis);
  assert.deepEqual(reply.analysis,plan);
  const run=()=>analyseReport(member,plan,question,"",context,signal(),()=>{});
  const result=await run();
  assert.equal(result.answer?.analysis?.headline,"There are 3 people.");
  assert.equal(result.answer?.analysis?.focus,0);
  assert.match(result.answer!.analysis!.detail,/No department represents 100%/);
  assert.equal(bodies.length,2);
  assert.match(bodies[1],/total.count/);
  assert.doesNotMatch(bodies.join(" "),/Private saved report|No department|@ask.invalid|Outsider/);
  const clarify=await analyseReport(member,{source:"clarify",design:null,useHighlight:false},question,"Which measure?",context,signal(),()=>{});
  assert.equal(clarify.context?.clarification,"Which measure?");
  assert.equal(bodies.length,2);
  await assert.rejects(analyseReport(member,{source:"expenses",design,useHighlight:false},question,"",undefined,signal(),()=>{}),/unavailable/);
  const focused={...plan,useHighlight:true,design:{...design,group:"jobTitle" as const}};
  const focus=(highlightedGroup:string)=>analyseReport(member,focused,"Explore that group","",{...context,highlightedGroup},signal(),()=>{});
  await assert.rejects(focus("Fabricated group"),/no longer/);
  responses.push(good);
  assert.deepEqual((await focus("No department")).answer?.data.definition.constraints.picks,[{field:"department",values:["No department"]}]);
  assert.doesNotMatch(bodies.at(-1)!,/No department|No job title/);
  responses.push({...good,detail:"{g9.name} represents {g9.share}."},{...good,headline:"There are 999 people."});
  await assert.rejects(run(),/verify/);
  unavailable=true;
  await assert.rejects(run());
  unavailable=false;
  changed=true;
  responses.push(good);
  await assert.rejects(run(),/changed during analysis/);
  changed=false;
  revoke=true;
  responses.push(good);
  await assert.rejects(run(),/unavailable/);
});

test("a broad analysis can proceed immediately and an accepted choice cannot trigger another analysis clarification",async t=>{
  const key=process.env.OPENAI_API_KEY;
  t.after(()=>{if (key) process.env.OPENAI_API_KEY=key; else delete process.env.OPENAI_API_KEY;});
  process.env.OPENAI_API_KEY="synthetic";
  const {aiModel}=await import("../src/lib/ai-provider");
  const {generateChatReply}=await import("../src/lib/ai-chat");
  const previous="do some analysis using ask a question on my data";
  const clarification="Would you like to see headcount by department or cases by status?";
  const {source,...design}=initialDefinition(questionSources(member).find(s=>s.kind==="people")!);
  const plan={source:"people",design,useHighlight:false};
  const options:string[][]=[];
  t.mock.method(globalThis,"fetch",async(_url:unknown,init:RequestInit)=>{
    const request=JSON.parse(String(init.body));
    const analysis=request.text.format.schema.properties.analysis;
    const schema=analysis.anyOf.find((s:{type:string})=>s.type==="object");
    options.push(schema.properties.source.enum);
    const output={answer:"I’ll start with workforce distribution.",analysis:plan,processIds:[],showWorkQueue:false,
      createProcessDescription:null,createMap:null,openLandscape:false,openAgentBuilderDomainId:null,openTemplateSetupDomainId:null,
      departmentRename:null,replyKind:"answer",clarification:null,conversationContext:null};
    return Response.json({id:"fixture-response",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"fixture-message",type:"message",role:"assistant",status:"completed",
        content:[{type:"output_text",text:JSON.stringify(output),annotations:[]}]}],
      usage:{input_tokens:20,output_tokens:40,total_tokens:60}});
  });
  for (const content of [previous,"yeah","do some analysis"]) {
    const analytics=analysisCatalog(member,content===previous ? undefined : {previous,clarification});
    assert.deepEqual(analytics.sources.map(s=>s.kind),["people","cases"]);
    const reply=await generateChatReply({model:aiModel("synthetic"),role:member.role,messages:[{role:"user",content}],
      workspace:{apps:[],departments:[],manageableDepartments:[]},guidance:null,analytics,signal:signal()});
    assert.ok("analysis" in reply);
    assert.deepEqual(reply.analysis,plan);
  }
  assert.deepEqual(options.map(s=>s.includes("clarify")),[true,false,false]);
  assert.ok(options.every(s=>s.includes("unavailable") && s.includes("people")));
});
