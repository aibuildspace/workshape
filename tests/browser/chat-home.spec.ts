import {test,expect} from "./fixtures";
import {saveAiApiKey} from "../../src/lib/ai-provider";
import {db} from "../../src/lib/db";

test("the logo starts fresh from Home and the drawer, while History restores the conversation and draft",async({workspace:w,signIn})=>{
  saveAiApiKey(w.owner,"browser-fixture-only-no-provider");
  try {
    const page=await signIn(w.owner);
    const dialog=page.getByRole("dialog",{name:"Ask Daywide"});
    const box=dialog.getByLabel("Message Daywide",{exact:true});
    const logo=page.getByRole("link",{name:"Daywide home",exact:true});
    const history=dialog.getByRole("button",{name:"Conversation history"});
    const messages=dialog.getByRole("log");
    const requests:string[][]=[];
    await page.route("**/api/home-chat",route=>{
      requests.push(route.request().postDataJSON().messages.map((m:{content:string})=>m.content));
      return route.fulfill({json:{source:"ai",answer:"Review the latest posted month."}});
    });
    const chatLogos=dialog.locator('img[src="/icon.svg"]');
    const promptCheck=dialog.getByRole("button",{name:"Check my prompt"});
    await expect(logo.locator("img")).toBeVisible();
    await expect(history).toBeVisible();
    await expect(dialog.locator(".ai-sidebar-header")).not.toContainText(/Ask Daywide|New chat/);
    await expect(chatLogos).toHaveCount(0);
    await box.fill("Review my budget");
    await expect(promptCheck).toHaveCount(0);
    await box.press("Enter");
    await expect(messages).toContainText("latest posted month");
    await expect(chatLogos).toHaveCount(0);
    await box.fill("Compare the accounts");
    await logo.click();
    await expect(box).toHaveValue("");
    await expect(messages).not.toContainText("Review my budget");
    await page.reload();
    await expect(box).toHaveValue("");
    await dialog.getByRole("button",{name:"Analyse my data"}).click();
    await expect(messages).toContainText("latest posted month");
    expect(requests[1]).toEqual(["Analyse my data and show me what stands out."]);
    await history.click();
    await dialog.getByRole("button",{name:/Review my budget/}).click();
    await expect(messages).toContainText("latest posted month");
    await expect(box).toHaveValue("Compare the accounts");
    await page.getByRole("link",{name:"Tools",exact:true}).first().click();
    await page.waitForURL("**/tools");
    await page.getByRole("button",{name:"Ask Daywide",exact:true}).click();
    await expect(box).toHaveValue("Compare the accounts");
    await expect(dialog.locator(".ai-sidebar-header")).not.toContainText("Ask Daywide");
    await box.fill("Keep the new draft");
    await expect(chatLogos).toHaveCount(0);
    await expect(promptCheck).toHaveCount(0);
    await logo.click();
    await page.waitForURL("**/");
    await expect(box).toHaveValue("");
    await expect(messages).not.toContainText("Review my budget");
    await page.setViewportSize({width:375,height:812});
    await history.click();
    await dialog.getByRole("button",{name:/Review my budget/}).click();
    await expect(box).toHaveValue("Keep the new draft");
    await expect(messages).toContainText("latest posted month");
    expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
    await history.click();
    await logo.click();
    await expect(box).toHaveValue("");
    await expect(dialog.getByRole("button",{name:"Analyse my data"})).toBeVisible();
  } finally {db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run();}
});

test("history checks report access and data before restoring a chart in the same tab",async({workspace:w,signIn})=>{
  const {createTeamAction}=await import("../../src/lib/team-tools");
  const {setDomainMember}=await import("../../src/lib/workflow");
  const page=await signIn(w.worker);
  const dialog=page.getByRole("dialog",{name:"Ask Daywide"});
  const logo=page.getByRole("link",{name:"Daywide home",exact:true});
  const answer=dialog.getByRole("region",{name:"Answer"});
  const back=async()=>{
    await dialog.getByRole("button",{name:"Conversation history"}).click();
    await dialog.getByRole("button",{name:/Who has overdue actions/}).first().click();
  };
  const add=()=>createTeamAction(w.hr,w.ops.id,{title:"Review expenses",details:"",assigneeId:w.worker.id,dueDate:"2020-01-01"});
  add();
  await dialog.getByRole("button",{name:"Explore reports"}).click();
  await dialog.getByRole("button",{name:/Who has overdue actions/}).first().click();
  await expect(answer.locator(".rb-chart svg")).toBeVisible();
  await logo.click();
  await back();
  await expect(answer.locator(".rb-chart svg")).toBeVisible();
  await logo.click();
  add();
  await back();
  await expect(dialog.getByRole("button",{name:"Refresh data"})).toBeVisible();
  await dialog.getByRole("button",{name:"Refresh data"}).click();
  await expect(answer.locator(".rb-totals strong").first()).toHaveText("2");
  await logo.click();
  setDomainMember(w.owner,w.ops.id,w.worker.id,null);
  await back();
  await dialog.getByRole("button",{name:"Refresh data"}).click();
  await expect(dialog.getByRole("alert")).toContainText(/unavailable/);
  await expect(answer).toHaveCount(0);
});

test("resuming an AI chart reuses the finding after a local read without another model request",async({workspace:w,signIn})=>{
  const {previewReport}=await import("../../src/lib/report-data");
  const {initialDefinition}=await import("../../src/lib/report-fields");
  saveAiApiKey(w.owner,"browser-fixture-only-no-provider");
  try {
    const page=await signIn(w.worker);
    const dialog=page.getByRole("dialog",{name:"Ask Daywide"});
    const answer=dialog.getByRole("region",{name:"Answer"});
    const data=previewReport(w.worker,initialDefinition({key:"people",kind:"people"}),"question");
    let calls=0;
    await page.route("**/api/home-chat",route=>{
      calls++;
      return route.fulfill({json:{source:"ai",answer:"Analysis",reportReply:{content:"Report analysis",answer:{
        data:{...data,choices:[]},origin:null,source:{kind:"people",label:"Employee list"},
        analysis:{headline:"Headcount across the directory",detail:"",metric:0,focus:null,groupsReviewed:1,followUps:[]},
      }}}});
    });
    await page.setViewportSize({width:1100,height:620});
    await dialog.getByRole("button",{name:"Analyse my data"}).click();
    await expect(answer).toContainText("Headcount across the directory");
    await expect(answer).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
    await expect(answer).toHaveCSS("border-top-width","0px");
    await expect(answer.locator(".rb-chart svg")).toBeVisible();
    await expect(dialog.getByRole("button",{name:"Latest message"})).toBeHidden();
    const speaker=dialog.locator(".ai-sidebar-assistant .ai-sidebar-turn > strong").last();
    expect((await answer.locator(".aq-insight h2").boundingBox())?.x).toBe((await speaker.boundingBox())?.x);
    await page.getByRole("link",{name:"Daywide home",exact:true}).click();
    await dialog.getByRole("button",{name:"Conversation history"}).click();
    await dialog.getByRole("button",{name:/Analyse my data and show/}).first().click();
    await expect(answer).toContainText("Headcount across the directory");
    expect(calls).toBe(1);
    await page.reload();
    await expect(dialog.getByRole("button",{name:"Refresh data"})).toBeVisible();
    await expect(answer).toHaveCount(0);
  } finally {db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run();}
});

test("owner reviews, edits and applies job titles inline without persisting the draft",async({workspace:w,signIn})=>{
  const {titleTargets,employeeRecordHistory}=await import("../../src/lib/organisation");
  saveAiApiKey(w.owner,"browser-fixture-only-no-provider");
  try {
    const page=await signIn(w.owner);
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(error.message));
    const dialog=page.getByRole("dialog",{name:"Ask Daywide"});
    const box=dialog.getByLabel("Message Daywide",{exact:true});
    const draft=titleTargets(w.owner,{names:[w.manager.name,w.worker.name],count:2});
    const rows=draft.rows.map(row=>({...row,jobTitle:"Sample suggested title"}));
    await page.route("**/api/home-chat",route=>route.fulfill({json:{source:"ai",answer:"Review job titles.",
      titleDraft:{...draft,rows}}}));
    async function ask() {
      await box.fill("Suggest job titles for two people");
      await box.press("Enter");
      await expect(dialog.getByRole("group",{name:"Review job titles"})).toBeVisible();
    }
    await ask();
    await dialog.getByRole("button",{name:"Discard",exact:true}).click();
    await expect(dialog.getByText(/preview discarded/)).toBeVisible();
    expect(employeeRecordHistory(w.owner,w.worker.id)).toHaveLength(0);
    await ask();
    await page.setViewportSize({width:375,height:812});
    const input=dialog.getByLabel("Job title for "+w.worker.name);
    await input.fill("Test Analyst");
    const stored=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]));
    expect(stored).not.toContain("Sample suggested title");
    expect(stored).not.toContain("Test Analyst");
    await dialog.getByRole("button",{name:"Apply job titles (2)"}).click();
    await expect(dialog.getByText(/Updated 2 job titles/)).toBeVisible();
    expect(employeeRecordHistory(w.owner,w.worker.id)[0].jobTitle).toBe("Test Analyst");
    await page.goto("/objects/employees?person="+w.worker.id);
    await expect(page.getByLabel("Job title",{exact:true}).filter({visible:true})).toHaveValue("Test Analyst");
    expect(errors).toEqual([]);
  } finally { db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run(); }
});

test("a reporting change needs an explicit Apply and stays out of stored previews", async ({workspace:w,signIn}) => {
  const {createAccount} = await import("../../src/lib/accounts");
  const {draftReportingLine,employeeRecordHistory} = await import("../../src/lib/organisation");
  const employee = "Local Admin " + w.suffix;
  const id = createAccount({name:employee,email:"local-admin-" + w.suffix + "@browser.invalid",
    role:"function_owner",password:w.password});
  const reportingDraft = draftReportingLine(w.owner,{employee,manager:w.owner.name});
  saveAiApiKey(w.owner,"browser-fixture-only-no-provider");
  try {
    const page = await signIn(w.owner);
    const chat = page.getByRole("dialog",{name:"Ask Daywide"});
    const box = chat.getByLabel("Message Daywide",{exact:true});
    await page.route("**/api/home-chat",route => route.fulfill({json:{source:"ai",answer:"Review this change.",reportingDraft}}));
    async function ask() {
      await box.fill(employee+" reports to "+w.owner.name);
      await box.press("Enter");
      await expect(chat.getByRole("group",{name:"Review reporting line"})).toContainText(employee);
    }
    await ask();
    await chat.getByRole("button",{name:"Discard",exact:true}).click();
    await expect(chat.getByText(/preview discarded/)).toBeVisible();
    await ask();
    expect(employeeRecordHistory(w.owner,id)).toHaveLength(0);
    expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain(id);
    await chat.getByRole("button",{name:"Apply reporting change"}).click();
    await expect(chat.getByText(/Reporting line updated/)).toBeVisible();
    expect(employeeRecordHistory(w.owner,id)[0].managerId).toBe(w.owner.id);
    await page.goto("/objects/employees?person="+id);
    await expect(page.getByRole("region",{name:employee,exact:true}).getByLabel("Reports to")).toHaveValue(w.owner.id);
  } finally { db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run(); }
});
