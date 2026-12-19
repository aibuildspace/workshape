import { test, expect } from "./fixtures";
import { createTeamAction } from "../../src/lib/team-tools";
import { setDomainMember } from "../../src/lib/workflow";

test("Tools opens the default builder and a department admin publishes a refreshable object",async({workspace:w,signIn})=>{
  const admin=await signIn(w.hr),member=await signIn(w.worker),other=await signIn(w.outsider);
  const source="Action tracker · "+w.ops.name;
  const title="Operations review "+w.suffix;
  const post=(title:string)=>createTeamAction(w.hr,w.ops.id,{title,assigneeId:w.worker.id,details:"",dueDate:"2020-01-01"});
  post("Prepare invoices");
  await admin.getByRole("navigation",{name:"Main navigation"}).getByRole("link",{name:"Tools",exact:true}).click();
  await admin.getByRole("link",{name:"AI report builder",exact:true}).click();
  await expect(admin.getByRole("heading",{name:"AI report builder",level:1})).toBeVisible();
  await expect(admin.getByText(/AI is off/)).toBeVisible();
  await admin.setViewportSize({width:375,height:812});
  await admin.getByLabel("Data source").selectOption({label:source});
  await expect(admin.getByRole("button",{name:w.worker.name,exact:true})).toBeVisible();
  await admin.getByRole("combobox",{name:"Filter",exact:true}).selectOption("overdue");
  await admin.getByLabel("Report title").fill(title);
  await admin.getByRole("combobox",{name:"Display",exact:true}).selectOption("table");
  await expect(admin.getByRole("heading",{name:title})).toBeVisible();
  expect(await admin.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  await admin.getByRole("button",{name:"Save private report"}).click();
  const publish=admin.getByRole("button",{name:"Publish to "+w.ops.name});
  await expect(publish).toBeVisible();
  const url=admin.url();
  await member.goto(url);
  await expect(member.getByRole("heading",{name:"Page unavailable"})).toBeVisible();
  await publish.click();
  await expect(admin.getByRole("button",{name:"Withdraw v1"})).toBeVisible();
  await other.goto(url);
  await expect(other.getByRole("heading",{name:"Page unavailable"})).toBeVisible();
  await member.goto("/objects?q="+encodeURIComponent(title));
  await member.getByRole("link",{name:title+" in "+w.ops.name}).click();
  await expect(member.getByRole("button",{name:"Make a copy"})).toBeVisible();
  await expect(member.getByRole("button",{name:/Publish|Withdraw/})).toHaveCount(0);
  post("Reconcile ledger");
  await member.getByRole("button",{name:"Refresh data"}).click();
  await expect(member.getByRole("cell",{name:"2",exact:true})).toBeVisible();
  await member.getByRole("cell",{name:"2",exact:true}).click();
  await expect(member.getByRole("link",{name:/Reconcile ledger/})).toBeVisible();
  await member.getByRole("button",{name:w.worker.name,exact:true}).click();
  await expect(member.getByRole("link",{name:/Reconcile ledger/})).toHaveCount(0);
  await admin.getByRole("button",{name:"Edit report"}).click();
  await admin.getByLabel("Report title").fill(title+" revised");
  await admin.getByRole("button",{name:"Save new version"}).click();
  await expect(admin.getByText(/Private v2/)).toBeVisible();
  await member.reload();
  await expect(member.getByRole("heading",{name:title,exact:true})).toBeVisible();
  await publish.click();
  await expect(admin.getByRole("button",{name:"Withdraw v2"})).toBeVisible();
  await member.reload();
  await expect(member.getByRole("heading",{name:title+" revised"})).toBeVisible();
  setDomainMember(w.owner,w.ops.id,w.worker.id,null);
  await member.reload();
  await expect(member.getByRole("heading",{name:"Page unavailable"})).toBeVisible();
});

test("Administration controls workspace availability and existing private reports survive disable and restore",async({workspace:w,signIn})=>{
  const owner=await signIn(w.owner),member=await signIn(w.worker);
  await member.goto("/tools/report-builder");
  await member.getByLabel("Report title").fill("Directory overview");
  await member.getByRole("button",{name:"Save private report"}).click();
  await expect(member.getByRole("button",{name:"Edit report"})).toBeVisible();
  const url=member.url();
  await owner.goto("/admin");
  await owner.getByRole("button",{name:"Turn off report builder"}).click();
  const enable=owner.getByRole("button",{name:"Turn on report builder"});
  await expect(enable).toBeVisible();
  try {
    await member.goto("/tools");
    await expect(member.getByRole("link",{name:"AI report builder",exact:true})).toHaveCount(0);
    await member.goto(url);
    await expect(member.getByRole("heading",{name:"Page unavailable"})).toBeVisible();
  } finally {
    await enable.click();
    await expect(owner.getByRole("button",{name:"Turn off report builder"})).toBeVisible();
  }
  await member.goto(url);
  await expect(member.getByRole("heading",{name:"Directory overview"})).toBeVisible();
});

test("Finance charts drill into the tapped measure, keep gaps, and preserve the author's chart",async({workspace:w,signIn,browser})=>{
  const {importLedger,createFinanceVersion,submitFinanceVersion,approveFinanceVersion}=await import("../../src/lib/finance");
  const {saveReportingAccounts}=await import("../../src/lib/finance-reports");
  const id=w.money.id;
  importLedger(w.finance,id,"costs.csv",[
    "journal,period,account,cost_center,description,debit,credit",
    "J1,2026-11,Travel,OPS,Work trip,200,0","J1,2026-11,Bank,OPS,Payment,0,200",
    "J2,2026-11,Travel,IT,Workshop,50,0","J2,2026-11,Bank,IT,Payment,0,50",
    "J3,2026-11,Travel,CS,Customer visit,30,0","J3,2026-11,Bank,CS,Payment,0,30",
  ].join("\n"));
  const plan=createFinanceVersion(w.worker,id,"budget","Plan",
    "period,account,cost_center,amount\n2026-11,Travel,OPS,100\n2026-11,Travel,IT,75");
  submitFinanceVersion(w.worker,id,plan.id);
  approveFinanceVersion(w.finance,id,plan.id);
  saveReportingAccounts(w.finance,id,{revision:0,changes:[
    {account:"Travel",label:"",category:"expense",group:"",subgroup:"",activity:"operating"},
    {account:"Bank",label:"",category:"cash",group:"",subgroup:"",activity:""},
  ]});
  const author=await signIn(w.finance),member=await signIn(w.worker);
  await author.goto("/tools/report-builder");
  const select=(name:string)=>author.getByRole("combobox",{name,exact:true});
  await select("Data source").selectOption({label:"Finance expenses · "+w.money.name});
  const controls=author.getByRole("group",{name:"Report controls"});
  await expect(controls.getByLabel("Review month")).toHaveValue("2026-11");
  await controls.getByLabel("Review month").fill("2026-10");
  await controls.getByRole("button",{name:"Use latest"}).click();
  await expect(controls.getByLabel("Review month")).toHaveValue("2026-11");
  const settings=author.getByRole("region",{name:"Report settings"});
  const sheet=author.getByRole("region",{name:"Report preview"});
  for (const width of [1380,375]) {
    await author.setViewportSize({width,height:850});
    const layout=(await sheet.boundingBox())!;
    for (const row of [controls,settings]) {
      const area=(await row.boundingBox())!;
      expect(area.y+area.height).toBeLessThanOrEqual(layout.y);
      expect(area.width).toBeGreaterThan(layout.width*0.8);
    }
    expect(await author.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  }
  await author.setViewportSize({width:1380,height:850});
  await select("Measure").selectOption("variance");
  const chart=author.locator(".rb-chart");
  const negative=chart.locator('svg path[fill="#ab4157"]');
  await expect(negative).toHaveCount(1);
  await negative.hover();
  await expect(chart).toContainText("-25.00");
  await expect(author.getByRole("row",{name:/CS/})).toContainText("—");
  await select("Display").selectOption("compare");
  await expect(chart.getByText("Budget",{exact:true})).toBeVisible();
  await author.getByRole("button",{name:"Save private report"}).click();
  await author.getByRole("button",{name:"Publish to "+w.money.name}).click();
  await expect(author.getByRole("button",{name:"Withdraw v1"})).toBeVisible();
  const context=await browser.newContext({storageState:await member.context().storageState(),hasTouch:true,
    viewport:{width:375,height:812}});
  try {
    const phone=await context.newPage();
    await phone.goto(author.url());
    const view=phone.getByRole("combobox",{name:"View as"});
    await expect(view).toHaveValue("compare");
    const bar=phone.getByRole("group",{name:"Report controls"});
    const centre=bar.getByRole("combobox",{name:"Cost centre"});
    await centre.selectOption({label:"IT"});
    await expect(phone.locator(".rb-totals strong").first()).toHaveText("50.00");
    await bar.getByRole("button",{name:"Remove Cost centre · IT"}).click();
    await expect(phone.locator(".rb-totals strong").first()).toHaveText("280.00");
    await centre.selectOption({label:"Choose several…"});
    const dialog=phone.getByRole("dialog",{name:"Report filters"});
    await dialog.getByRole("checkbox",{name:"OPS"}).check();
    await dialog.getByRole("checkbox",{name:"CS"}).check();
    await dialog.getByRole("button",{name:"Apply filters"}).click();
    await expect(phone.locator(".rb-totals strong").first()).toHaveText("230.00");
    await bar.getByRole("button",{name:"Reset to saved"}).click();
    await expect(phone.locator(".rb-totals strong").first()).toHaveText("280.00");
    const svg=phone.locator(".rb-chart svg");
    await svg.locator('path[fill="#b66a17"]').first().tap();
    await expect(phone.getByRole("button",{name:"OPS",exact:true})).toHaveAttribute("aria-expanded","true");
    await expect(phone.locator(".rb-details")).toContainText("Budget");
    await expect(phone.locator(".rb-details")).toContainText("100.00");
    await view.selectOption("scatter");
    await expect(phone.getByText(/2 of 3/)).toBeVisible();
    await expect(svg.locator('path[stroke-dasharray]')).toBeVisible();
    await svg.locator('path[fill="#235c85"]').nth(1).tap();
    await expect(phone.getByRole("button",{name:"IT",exact:true})).toHaveAttribute("aria-expanded","true");
    await view.selectOption("combo");
    await expect(svg.getByText("Budget",{exact:true})).toBeVisible();
    await view.selectOption("line");
    await expect(svg).toBeVisible();
    await view.selectOption("table");
    await expect(svg).toHaveCount(0);
    await phone.reload();
    await expect(view).toHaveValue("compare");
    expect(await phone.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
    await phone.getByRole("button",{name:"IT",exact:true}).press("Enter");
    await phone.locator(".rb-details a").first().click();
    await expect(phone.getByRole("region",{name:"Matching ledger postings"}).getByText("Workshop")).toBeVisible();
  } finally { await context.close(); }
});

test("action report charts handle a long grouping, switch to a doughnut and keep the keyboard table",async({workspace:w,signIn})=>{
  const page=await signIn(w.worker);
  for (let i=1;i<=12;i++) createTeamAction(w.hr,w.ops.id,{
    title:"Review month "+i,details:"",assigneeId:w.worker.id,dueDate:"2026-"+String(i).padStart(2,"0")+"-10",
  });
  await page.goto("/tools/report-builder");
  const select=(name:string)=>page.getByRole("combobox",{name,exact:true});
  await select("Data source").selectOption({label:"Action tracker · "+w.ops.name});
  await select("Group by").selectOption("due");
  await select("Display").selectOption("columns");
  const chart=page.locator(".rb-chart");
  await expect(chart.locator("svg")).toBeVisible();
  await expect(chart).toContainText("2026-01");
  await expect(chart).not.toContainText("2026-12");
  await expect(page.getByRole("button",{name:"2026-12",exact:true})).toBeVisible();
  await chart.evaluate(element=>element.scrollIntoView({block:'center'}));
  const slider=(await chart.boundingBox())!;
  const y=slider.y+slider.height-14;
  await page.mouse.move(slider.x+slider.width*0.4,y);
  await page.mouse.down();
  await page.mouse.move(slider.x+slider.width*0.84,y,{steps:14});
  await page.mouse.up();
  await expect(chart).toContainText("2026-12");
  await expect(chart).not.toContainText("2026-01");
  await chart.locator('svg path[fill^="url("]').first().click();
  await expect(page.locator(".rb-details")).toContainText("Review month 5");
  await select("Display").selectOption("donut");
  await expect(chart.getByText("2026-01",{exact:true})).toBeVisible();
  await expect(chart.locator(".rb-ring-total strong")).toHaveText("12");
  await chart.evaluate(element=>element.scrollIntoView({block:'center'}));
  const box=(await chart.boundingBox())!;
  // The first slice starts at the top of the ring.
  await page.mouse.click(box.x+box.width/2+16,box.y+box.height*0.14);
  await expect(page.locator(".rb-details")).toContainText("Review month 1");
  await select("Display").selectOption("table");
  await expect(chart).toHaveCount(0);
  await page.getByRole("button",{name:"2026-12",exact:true}).press("Enter");
  await expect(page.locator(".rb-details")).toContainText("Review month 12");
});

test("saved report filters support drill-down, date bounds, ranked groups and a temporary reader view",async({workspace:w,signIn})=>{
  const author=await signIn(w.hr),reader=await signIn(w.worker);
  for (const [i,month] of ["01","02","02","03","03","03","04"].entries()) {
    createTeamAction(w.hr,w.ops.id,{title:"Check item "+i,details:"",assigneeId:w.worker.id,dueDate:"2026-"+month+"-15"});
  }
  await author.goto("/tools/report-builder");
  const select=(name:string)=>author.getByRole("combobox",{name,exact:true});
  await select("Data source").selectOption({label:"Action tracker · "+w.ops.name});
  await select("Group by").selectOption("due");
  await select("Display").selectOption("area");
  await expect(author.locator(".rb-chart svg")).toBeVisible();
  await author.getByRole("button",{name:"Filters",exact:true}).click();
  const modal=author.getByRole("dialog",{name:"Report filters"});
  await modal.getByLabel("Due from").fill("2026-03");
  await modal.getByLabel("Due through").fill("2026-02");
  const apply=modal.getByRole("button",{name:"Apply filters"});
  await apply.click();
  await expect(modal.getByRole("alert")).toContainText("start month");
  await modal.getByLabel("Due from").fill("2026-02");
  await modal.getByLabel("Due through").fill("2026-04");
  await modal.locator("summary").filter({hasText:"Due month"}).click();
  for (const month of ["2026-02","2026-03","2026-04"]) await modal.getByRole("checkbox",{name:month}).check();
  await modal.getByLabel("Minimum count").fill("2");
  await modal.getByLabel("Group limit").fill("2");
  await apply.click();
  await expect(modal).toBeHidden();
  await expect(author.locator(".rb-totals strong").first()).toHaveText("5");
  await expect(author.getByRole("button",{name:"2026-01"})).toHaveCount(0);
  await author.getByRole("button",{name:"Save private report"}).click();
  await author.getByRole("button",{name:"Publish to "+w.ops.name}).click();
  await expect(author.getByRole("button",{name:"Withdraw v1"})).toBeVisible();

  await reader.goto(author.url());
  await expect(reader.locator(".rb-totals strong").first()).toHaveText("5");
  const view=reader.getByRole("combobox",{name:"View as"});
  const chart=reader.locator(".rb-chart");
  for (const display of ["pie","dots","treemap"]) {
    await view.selectOption(display);
    await expect(chart.locator("svg")).toBeVisible();
  }
  await chart.evaluate(el=>el.scrollIntoView({block:"center"}));
  const box=(await chart.boundingBox())!;
  await reader.mouse.click(box.x+box.width/3,box.y+box.height/2);
  await expect(reader.locator(".rb-details a").first()).toBeVisible();
  const name=await reader.locator(".rb-table [aria-expanded=true]").innerText();
  await expect(reader.locator(".rb-details a").first()).toContainText(name+"-15");
  await reader.setViewportSize({width:375,height:812});
  await reader.getByRole("button",{name:/^Filters/}).click();
  const mobile=reader.getByRole("dialog",{name:"Report filters"});
  await mobile.getByLabel("Maximum count").fill("2");
  await mobile.getByRole("button",{name:"Apply filters"}).click();
  await expect(reader.locator(".rb-totals strong").first()).toHaveText("2");
  await expect(reader.getByRole("table",{name:"Report figures"}).getByRole("button",{name:"2026-03"})).toHaveCount(0);
  await reader.getByRole("button",{name:"Refresh data"}).click();
  await expect(reader.locator(".rb-totals strong").first()).toHaveText("2");
  await expect(view).toHaveValue("treemap");
  await reader.getByRole("button",{name:"Reset to saved"}).click();
  await expect(reader.locator(".rb-totals strong").first()).toHaveText("5");
  await expect(view).toHaveValue("area");
  await reader.getByRole("button",{name:/^Filters/}).click();
  await mobile.getByRole("button",{name:"Clear filters"}).click();
  await mobile.getByRole("button",{name:"Apply filters"}).click();
  await expect(reader.locator(".rb-totals strong").first()).toHaveText("7");
  await reader.reload();
  await expect(reader.locator(".rb-totals strong").first()).toHaveText("5");
  expect(await reader.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
});
