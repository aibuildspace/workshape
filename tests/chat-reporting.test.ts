import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { generateChatReply } from "../src/lib/ai-chat";
import { aiModel } from "../src/lib/ai-provider";
import { setAssistantEnabled } from "../src/lib/assistant-settings";
import { applyReportingLine, createDirectoryPerson, draftReportingLine, employeeRecordHistory,
  organisationChart, setDirectoryPersonArchived, updateEmployeeRecord } from "../src/lib/organisation";
import { caseDetail, decideCase, listCases, requestStatus, saveDefinition, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";
function account(name: string, role: Role = "function_owner") {
  const email = randomUUID() + "@example.invalid";
  createAccount({name,email,role,password:"Synthetic directory test password"});
  return accountByEmail(email)!;
}
const admin = account("Admin");
const local = account("Local Admin");
const manager = account("Robin", "manager");
const request = {employee:"local admin",manager:"admin"};
function change({personId, expectedRevision, managerId, managerRevision}: ReturnType<typeof draftReportingLine>) {
  return {actorId:admin.id,personId,expectedRevision,managerId,managerRevision};
}

test("only a current owner can preview and apply a validated reporting line", () => {
  const preview = draftReportingLine(admin, request);
  assert.equal(preview.employee,local.name);
  assert.equal(preview.manager,admin.name);
  assert.equal(preview.previousManager,null);
  assert.equal(employeeRecordHistory(admin,local.id).length,0);
  const input = change(preview);
  assert.throws(() => draftReportingLine(manager, request), /HR function owner/);
  assert.throws(() => applyReportingLine({...manager,role:"function_owner"},{...input,actorId:manager.id}), /HR function owner/);
  assert.throws(() => applyReportingLine(local,input), /signed-in/);
  assert.throws(() => applyReportingLine(admin,{...input,role:"manager"}), /signed-in/);
  assert.throws(() => applyReportingLine(admin,{...input,managerId:manager.id}), /another HR function owner/);
  assert.throws(() => applyReportingLine(admin,{...input,managerId:local.id}), /cycle/);
  assert.throws(() => draftReportingLine(admin,{...request,employee:"local"}), /couldn’t find/);
  setAssistantEnabled(admin,false);
  assert.throws(() => applyReportingLine(admin,input), /enabled AI assistant/);
  setAssistantEnabled(admin,true);
  updateEmployeeRecord(admin,{personId:admin.id,expectedRevision:1,managerId:null,jobTitle:"Director",department:""});
  assert.throws(() => applyReportingLine(admin,input), /fresh preview/);
  assert.equal(employeeRecordHistory(admin,local.id).length,0);
  const fresh = change(draftReportingLine(admin,request));
  assert.equal(applyReportingLine(admin,fresh).changed,true);
  assert.throws(() => applyReportingLine(admin,fresh), /fresh preview/);
  assert.throws(() => draftReportingLine(admin,request), /already reports/);
  assert.throws(() => draftReportingLine(admin,{employee:"Admin",manager:"Local Admin"}), /cycle/);
  assert.equal(employeeRecordHistory(admin,local.id)[0].changedBy,admin.name);
  assert.equal(accountByEmail(local.email)?.role,"function_owner");
  assert.equal(organisationChart(manager).people.find(p => p.id === local.id)?.managerId,admin.id);
});

test("owner reporting changes route future requests and preserve recorded participants", () => {
  const requester = account("Test Owner");
  updateEmployeeRecord(admin,{personId:requester.id,expectedRevision:1,managerId:admin.id,jobTitle:"",department:""});
  const next = account("New Owner");
  const process = saveDefinition(admin, {id:null,revision:0,ownerId:admin.id,hrReviewerId:"",questions:[],
    draft:{name:"Test request",purpose:"Check manager routing.",escalation:null,
      fields:[{key:"details",label:"Details",type:"text",required:true,options:[]}]}},true);
  const submit = () => submitRequest(accountByEmail(requester.email)!,{processId:process.id,version:1,
    answers:{details:"Test"},requestKey:randomUUID()}).id;
  const before = submit();
  const preview = draftReportingLine(admin,{employee:requester.name,manager:next.name});
  assert.equal(preview.previousManager,admin.name);
  applyReportingLine(admin,change(preview));
  const after = submit();
  assert.equal(requestStatus(admin,before).assignedName,admin.name);
  assert.equal(caseDetail(next,after).assignedName,next.name);
  assert.deepEqual(listCases(next).map(row => row.id),[after]);
  assert.throws(() => requestStatus(next,before));
  assert.throws(() => caseDetail(admin,after));
  assert.throws(() => decideCase(admin,after,1,"approve",""));
});

test("directory changes reject ambiguous names and archived records and preserve the rest of the profile", () => {
  const data = {name:"Pat",jobTitle:"Lead",department:"Sales",managerId:null,isManager:true};
  const pat = createDirectoryPerson(admin,data);
  const first = createDirectoryPerson(admin,{...data,name:"Alex"});
  const other = createDirectoryPerson(admin,{...data,name:"Alex"});
  const request = {employee:"Pat", manager:"Alex"};
  assert.throws(() => draftReportingLine(admin,request), /More than one/);
  setDirectoryPersonArchived(admin,other.id,1,true);
  const stale = change(draftReportingLine(admin,request));
  setDirectoryPersonArchived(admin,first.id,1,true);
  assert.throws(() => applyReportingLine(admin,stale), /fresh preview/);
  applyReportingLine(admin,change(draftReportingLine(admin,{employee:"Pat", manager:manager.name})));
  const saved = organisationChart(manager).people.find(row => row.id === pat.id)!;
  assert.equal(saved.jobTitle,data.jobTitle);
  assert.equal(saved.department,data.department);
  assert.equal(saved.managerId,manager.id);
  assert.equal(saved.isManager,true);
});

test("a follow-up resolves the model's names locally without giving the model write access", async t => {
  const old = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-reporting-test";
  t.after(() => { if (old === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = old; });
  const employee = account("Branch Admin");
  const plan = {answer:"Done",reportingRequest:{employee:employee.name,manager:admin.name},titleRequest:null,
    processIds:[],showWorkQueue:false,createProcessDescription:null,createMap:null,openLandscape:false,
    openAgentBuilderDomainId:null,openTemplateSetupDomainId:null,conversationContext:null,departmentRename:null,
    replyKind:"answer",clarification:null};
  const provider = t.mock.method(globalThis,"fetch",async (_url:string,request:RequestInit) => {
    const body = String(request.body);
    assert.ok(!body.includes(employee.id) && !body.includes(admin.email) && !body.includes(manager.name));
    return Response.json({id:"test",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"reply",type:"message",role:"assistant",status:"completed",
        content:[{type:"output_text",text:JSON.stringify(plan),annotations:[]}]}],usage:{input_tokens:15,output_tokens:5,total_tokens:20}});
  });
  const input = {model:aiModel("synthetic"), role:admin.role, workspace:{directoryActor:admin,apps:[],departments:[],manageableDepartments:[]},
    messages:[{role:"user",content:"Branch Admin reports to Admin"},{role:"assistant",content:"Use the Employee list."},
      {role:"user",content:"Can you do that?"}],guidance:null,signal:AbortSignal.timeout(5000)} as const;
  const result = await generateChatReply(input);
  assert.equal(result.response.reportingDraft?.personId,employee.id);
  assert.equal(result.response.reportingDraft?.managerId,admin.id);
  assert.match(result.response.answer,/Review/);
  provider.mock.mockImplementation(async () => { throw new Error("Provider unavailable"); });
  await assert.rejects(generateChatReply(input));
  assert.equal(employeeRecordHistory(admin,employee.id).length,0);
});
