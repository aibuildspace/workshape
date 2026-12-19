import test from "node:test";
import assert from "node:assert/strict";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { generateChatReply } from "../src/lib/ai-chat";
import { aiModel } from "../src/lib/ai-provider";
import { setAssistantEnabled } from "../src/lib/assistant-settings";
import { applyJobTitles, createDirectoryPerson, employeeList, employeeRecordHistory, organisationChart,
  setDirectoryPersonArchived, titleTargets } from "../src/lib/organisation";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "hr") {
  const email = name + "@example.invalid";
  createAccount({name, email, role, password:"Synthetic directory test password"});
  return accountByEmail(email)!;
}
const admin = account("Owner", "function_owner");
const hr = account("Reviewer", "hr");
const directory = createDirectoryPerson(admin, {name:"Directory", jobTitle:"Old title", department:"People", managerId:null, isManager:true});
const everyone = {names:[], count:3};
const batch = () => ({actorId:admin.id, everyone:true,
  changes:titleTargets(admin,everyone).rows.map(({personId,expectedRevision}) => ({personId,expectedRevision,jobTitle:"Analyst"}))});

test("only the current owner can assign titles, with fresh revisions for every active person", () => {
  const input = batch();
  assert.throws(() => titleTargets(hr, everyone), /HR function owner/);
  assert.throws(() => applyJobTitles({...hr,role:"function_owner"}, {...input,actorId:hr.id}), /HR function owner/);
  assert.throws(() => applyJobTitles(admin, {...input,actorId:hr.id}), /signed-in/);
  assert.throws(() => titleTargets(admin, {names:[],count:2}), /selection contains/);
  assert.throws(() => titleTargets(admin, {names:["Nobody"],count:null}), /uniquely match/);
  assert.throws(() => applyJobTitles(admin, {...input,changes:[input.changes[0],input.changes[0]]}), /only once/);
  assert.throws(() => applyJobTitles(admin, {...input,changes:[{...input.changes[0],role:"manager"}]}), /Check/);
  const stale = structuredClone(input);
  stale.changes[2].expectedRevision++;
  assert.throws(() => applyJobTitles(admin, stale), /fresh preview/);
  assert.equal(employeeRecordHistory(admin,directory.id).length,1);
  assert.equal(employeeRecordHistory(admin,admin.id).length,0);
  setAssistantEnabled(admin,false);
  assert.throws(() => applyJobTitles(admin,input), /enabled AI assistant/);
  setAssistantEnabled(admin,true);
  assert.deepEqual(applyJobTitles(admin,input),{updated:3});
  assert.throws(() => applyJobTitles(admin,input), /fresh preview/);
  assert.equal(employeeRecordHistory(admin,directory.id)[0].previousJobTitle,"Old title");
  assert.equal(employeeRecordHistory(admin,hr.id)[0].changedBy,admin.name);
  assert.equal(accountByEmail(hr.email)?.role,"hr");
  const chart = organisationChart(hr).people;
  assert.ok(chart.every(person => person.jobTitle === "Analyst"));
  assert.equal(chart.find(p => p.id === directory.id)?.department,"People");
  assert.equal(chart.find(p => p.id === directory.id)?.isManager,true);
  const beforeArchive = batch();
  setDirectoryPersonArchived(admin,directory.id,2,true);
  assert.throws(() => applyJobTitles(admin,beforeArchive), /fresh preview/);
  assert.throws(() => titleTargets(admin,{names:["Directory"],count:1}), /uniquely match/);
});

test("the model can propose titles from a follow-up without receiving directory records or writing data", async t => {
  const old = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-title-test";
  t.after(() => { if (old === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = old; });
  const plan = {answer:"Done", reportingRequest:null, titleRequest:{names:[],count:2}, processIds:[],showWorkQueue:false,
    createProcessDescription:null,createMap:null,openLandscape:false,openAgentBuilderDomainId:null,
    openTemplateSetupDomainId:null,conversationContext:null,departmentRename:null,replyKind:"answer",clarification:null};
  const requests:string[] = [];
  const provider = t.mock.method(globalThis,"fetch",async (_url:string,request:RequestInit) => {
    requests.push(String(request.body));
    const output = requests.length === 1 ? plan : {titles:["Director","Recruiter"]};
    return Response.json({id:"test",created_at:1,model:"synthetic",status:"completed",
      output:[{id:"reply",type:"message",role:"assistant",status:"completed",
        content:[{type:"output_text",text:JSON.stringify(output),annotations:[]}]}],usage:{input_tokens:15,output_tokens:5,total_tokens:20}});
  });
  const input = {model:aiModel("synthetic"), role:admin.role, workspace:{directoryActor:admin,apps:[],departments:[],manageableDepartments:[]},
    messages:[{role:"user",content:"Suggest job titles for both staff"},{role:"assistant",content:"Which titles?"},
      {role:"user",content:"Make them up for testing."}],guidance:null,signal:AbortSignal.timeout(5000)} as const;
  const result = await generateChatReply(input);
  assert.equal(requests.length,2);
  assert.ok(requests.every(body => !body.includes(hr.id) && !body.includes(hr.email) && !body.includes(admin.id)));
  assert.deepEqual(result.response.titleDraft?.rows.map(row => row.jobTitle),["Director","Recruiter"]);
  assert.match(result.response.answer,/Review/);
  assert.equal(employeeList(admin).people.find(p=>p.id===hr.id)?.jobTitle,"Analyst");
  provider.mock.mockImplementation(async () => { throw new Error("Provider unavailable"); });
  await assert.rejects(generateChatReply(input));
  assert.equal(employeeRecordHistory(admin,hr.id).length,1);
});
