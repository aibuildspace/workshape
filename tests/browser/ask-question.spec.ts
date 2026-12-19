import { test, expect } from "./fixtures";
import { createTeamAction } from "../../src/lib/team-tools";

test("Ask a question uses live charts and source permissions even without a provider",async({workspace:w,signIn})=>{
  const page=await signIn(w.worker);
  const action=(title:string)=>createTeamAction(w.hr,w.ops.id,{title,details:"",assigneeId:w.worker.id,dueDate:"2020-01-01"});
  action("Check invoices");
  await page.goto("/tools");
  await page.getByRole("link",{name:"Ask a question",exact:true}).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("dialog",{name:"Ask Daywide"})).toBeVisible();
  await page.getByRole("button",{name:"Explore reports"}).click();
  await expect(page.getByLabel("Data source")).toHaveCount(0);
  await page.getByRole("button",{name:/Who has overdue actions/}).click();
  const log=page.getByRole("log",{name:"Conversation"});
  const answers=log.getByRole("region",{name:"Answer"});
  const answer=answers.first();
  await expect(answer.locator(".rb-totals strong").first()).toHaveText("1");
  await answer.locator('svg path[fill^="url("]').first().click();
  await expect(answer.locator(".rb-details")).toContainText("Check invoices");
  action("Check budget");
  await answer.getByLabel("View as").selectOption("donut");
  await answer.getByRole("button",{name:"Refresh data"}).click();
  await expect(answer.locator(".rb-ring-total strong")).toHaveText("2");
  await answer.locator(".aq-method summary").click();
  await expect(answer.locator(".aq-method")).toContainText("Count each matching record");
  await answer.getByRole("button",{name:"Group by status",exact:true}).click();
  await expect(answers).toHaveCount(2);
  await expect(answers.last().getByRole("heading",{name:"Count by status"})).toBeVisible();
  await expect(answer.locator(".rb-title")).toContainText("Overdue");
  action("Check remaining invoices");
  await answer.getByRole("button",{name:"Refresh data"}).click();
  await expect(answer.getByRole("heading",{name:"Count by assignee"})).toBeVisible();
  await expect(answer.locator(".rb-ring-total strong")).toHaveText("3");
  await page.setViewportSize({width:375,height:812});
  expect(await page.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  const other=await signIn(w.outsider);
  await other.goto("/tools/ask-a-question");
  await other.getByRole("button",{name:"Explore reports"}).click();
  await expect(other.getByRole("group",{name:"Reports and quick questions"})).not.toContainText(w.ops.name);
});

test("Assistant runs in Home and the sidebar, and its enterprise switch protects direct access",async({workspace:w,signIn})=>{
  const owner=await signIn(w.owner),member=await signIn(w.worker);
  const home=member.getByRole("dialog");
  await home.getByRole("button",{name:"Explore reports",exact:true}).click();
  await home.getByRole("button",{name:/How many people/}).click();
  await expect(home.locator(".rb-chart svg")).toBeVisible();
  await expect(home.getByRole("button",{name:"Back to chat"})).toHaveCount(0);
  await member.goto("/tools");
  await member.getByRole("button",{name:"Ask Daywide",exact:true}).click();
  await home.getByRole("button",{name:"Explore reports",exact:true}).click();
  await home.getByRole("button",{name:/How many people/}).click();
  await expect(home.locator(".rb-chart svg")).toBeVisible();
  await owner.goto("/admin");
  await owner.getByRole("button",{name:"Turn off AI assistant"}).click();
  const restore=owner.getByRole("button",{name:"Turn on AI assistant"});
  await expect(restore).toBeVisible();
  try {
    await home.getByRole("button",{name:"Refresh data"}).last().click();
    await expect(home.getByRole("alert")).toContainText(/unavailable/);
    await member.goto("/tools");
    await expect(member.getByRole("link",{name:"Ask a question",exact:true})).toHaveCount(0);
    await expect(member.getByRole("button",{name:"Ask Daywide"})).toHaveCount(0);
    await expect(member.getByRole("link",{name:"AI report builder",exact:true})).toBeVisible();
    await member.goto("/tools/ask-a-question");
    await expect(member.getByRole("heading",{name:"Page unavailable"})).toBeVisible();
    for (const path of ["","/coach","/assessment-example"])
      expect((await member.request.post("/api/home-chat"+path,{data:{}})).status()).toBe(403);
    await member.goto("/");
    await expect(member.getByRole("link",{name:"View my work"})).toBeVisible();
  } finally {
    await restore.click();
    await expect(owner.getByRole("button",{name:"Turn off AI assistant"})).toBeVisible();
  }
  await member.goto("/tools/ask-a-question");
  await expect(member.getByRole("dialog",{name:"Ask Daywide"})).toBeVisible();
});

test("a report explanation cites the saved version and drills into its evidence",async({workspace:w,signIn})=>{
  const page=await signIn(w.worker);
  const title="People review "+w.suffix;
  await page.goto("/tools/report-builder");
  await page.getByLabel("Report title").fill(title);
  await page.getByRole("button",{name:"Save private report"}).click();
  await expect(page.getByRole("button",{name:"Edit report"})).toBeVisible();
  const url=new URL(page.url());
  await page.getByRole("button",{name:"Explain this report"}).click();
  const answer=page.getByRole("dialog").getByRole("region",{name:"Answer"});
  await expect(answer.getByRole("link",{name:title+" · v1"})).toHaveAttribute("href",url.pathname+url.search);
  await expect(answer.getByRole("link",{name:/Employee list/})).toHaveAttribute("href","/objects/employees");
  await answer.getByRole("button",{name:/Source 1/}).click();
  await expect(answer.locator(".aq-method dl")).toBeVisible();
  await answer.getByRole("group",{name:"Sources"}).getByRole("button",{name:/records/}).click();
  await expect(answer.locator(".rb-details a").first()).toHaveAttribute("href",/objects\/employees/);
  await page.goto("/tools/ask-a-question");
  await page.getByRole("button",{name:"Explore reports"}).click();
  await page.getByRole("button",{name:new RegExp(title)}).click();
  await expect(page.getByRole("region",{name:"Answer"}).getByRole("link",{name:title+" · v1"})).toBeVisible();
});

test("Finance explains the variance and cites the cost centre behind it",async({workspace:w,signIn})=>{
  const {importLedger,createFinanceVersion,submitFinanceVersion,approveFinanceVersion}=await import("../../src/lib/finance");
  const {saveReportingAccounts}=await import("../../src/lib/finance-reports");
  const {saveReport}=await import("../../src/lib/report-builder");
  const {initialDefinition}=await import("../../src/lib/report-fields");
  const id=w.money.id;
  importLedger(w.finance,id,"expenses.csv",[
    "journal,period,account,cost_center,description,debit,credit",
    "J1,2026-11,Travel,OPS,Visit,200,0","J1,2026-11,Bank,OPS,Payment,0,200",
    "J2,2026-11,Travel,IT,Workshop,100,0","J2,2026-11,Bank,IT,Payment,0,100",
  ].join("\n"));
  const budget=createFinanceVersion(w.worker,id,"budget","Plan",
    "period,account,cost_center,amount\n2026-11,Travel,OPS,190\n2026-11,Travel,IT,60");
  submitFinanceVersion(w.worker,id,budget.id);
  approveFinanceVersion(w.finance,id,budget.id);
  saveReportingAccounts(w.finance,id,{revision:0,changes:[
    {account:"Travel",label:"",category:"expense",group:"",subgroup:"",activity:"operating"},
    {account:"Bank",label:"",category:"cash",group:"",subgroup:"",activity:""},
  ]});
  const definition={...initialDefinition({key:"expenses/"+id,kind:"expenses"}),display:"combo",month:"2026-11"};
  const report=saveReport(w.finance,{definition,current:null});
  const page=await signIn(w.finance);
  await page.goto("/tools/report-builder?report="+report);
  await page.getByRole("button",{name:"Explain this report"}).click();
  const answer=page.getByRole("dialog").getByRole("region",{name:"Answer"});
  await expect(answer.locator(".aq-insight h2")).toContainText("50.00 (20%) over budget");
  await expect(answer.locator(".aq-insight p")).toContainText("IT accounted for 80%");
  await expect(answer.getByRole("heading",{name:"Variance by cost centre"})).toBeVisible();
  await expect(answer.locator('.rb-chart svg path[fill="#147a77"]')).toBeVisible();
  await answer.getByRole("button",{name:"Source 2, view records for IT"}).click();
  await expect(answer.locator(".rb-details a")).toHaveAttribute("href",/costCenter=IT/);
  await page.getByRole("button",{name:"Close AI chat"}).click();
  await page.goto("/finance/"+id+"?view=reports&report=dashboard&period=2026-11&center=OPS");
  await page.getByRole("button",{name:"Explain this report"}).click();
  await expect(answer.locator(".aq-insight h2")).toContainText("10.00");
  await expect(answer.getByRole("group",{name:"Sources"})).toContainText("OPS");
  await expect(answer.getByRole("group",{name:"Sources"}).getByRole("link")).toHaveAttribute("href",/center=OPS/);
  await answer.getByRole("button",{name:"Source 2, view records for Travel"}).click();
  await expect(answer.locator(".rb-details a")).toHaveAttribute("href",/costCenter=OPS/);
});

test("model clarification, streamed report review and regular chat share one composer and transcript",async({workspace:w,signIn})=>{
  const { saveAiApiKey }=await import("../../src/lib/ai-provider");
  const { db }=await import("../../src/lib/db");
  saveAiApiKey(w.owner,"browser-fixture-only-no-provider");
  try {
    const page=await signIn(w.worker);
    const dialog=page.getByRole("dialog",{name:"Ask Daywide"});
    const log=dialog.getByRole("log",{name:"Conversation"});
    const composer=dialog.getByLabel("Message Daywide",{exact:true});
    const send=async(text:string)=>{await composer.fill(text);await composer.press("Enter");};
    const {initialDefinition}=await import("../../src/lib/report-fields");
    const {previewReport}=await import("../../src/lib/report-data");
    const data=previewReport(w.worker,initialDefinition({key:"people",kind:"people"}),"question");
    const sent:string[]=[];
    const clarification="Would you like a breakdown of active staff instead?";
    await page.route("**/api/home-chat",route=>{
      sent.push(route.request().postData() ?? "");
      const reportReply=sent.length===1 ? {content:clarification,context:{previous:"how much have I spent",clarification}} :
        sent.length===2 ? {content:"Analysis",answer:{data,origin:null,source:{kind:"people",label:"Employee list"},
          analysis:{headline:"The model reviewed the workforce.",detail:"",metric:0,focus:null,groupsReviewed:1,
            followUps:["How does the mix vary by job title?"]}}} : undefined;
      const reply={source:"ai",answer:"Your work queue is ready.",reportReply};
      if (sent.length===2) return route.fulfill({contentType:"application/x-ndjson",
        body:[{type:"review",groups:1},{type:"reply",reply}].map(event=>JSON.stringify(event)).join("\n")});
      return route.fulfill({json:reply});
    });
    await send("how much have I spent");
    await expect(log).toContainText(clarification);
    await expect(composer).toHaveValue("");
    await expect(dialog.getByRole("button",{name:"Back to chat"})).toHaveCount(0);
    await expect(dialog.getByLabel("Data source")).toHaveCount(0);
    await send("That would be helpful");
    const answer=log.getByRole("region",{name:"Answer"});
    await expect(answer).toContainText("The model reviewed the workforce.");
    await answer.getByRole("button",{name:"How does the mix vary by job title?"}).click();
    await expect(log).toContainText("Your work queue is ready.");
    await send("Open my work queue");
    await expect(log.locator(".ai-sidebar-assistant")).toHaveCount(4);
    expect(sent).toHaveLength(4);
    expect(JSON.parse(sent[1]).analysisContext.clarification).toBe(clarification);
    expect(JSON.parse(sent[2]).analysisContext.view.definition.source).toBe("people");
    expect(sent[2]).not.toContain("The model reviewed");
    expect(sent[3]).not.toContain("how much have I spent");
    expect(sent[3]).not.toContain("analysisContext");
    await expect(composer).toBeVisible();
    await page.unroute("**/api/home-chat");
    await page.route("**/api/home-chat",route=>route.fulfill({contentType:"application/x-ndjson",
      body:[{type:"review",groups:1},{type:"error",status:502,error:"Analysis unavailable."}].map(e=>JSON.stringify(e)).join("\n")}));
    await send("Compare those groups.");
    await expect(dialog).toContainText("Analysis unavailable.");
    await expect(composer).toHaveValue("Compare those groups.");
    await expect(dialog.getByRole("button",{name:"Retry message"})).toBeVisible();
  } finally {db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run();}
});
