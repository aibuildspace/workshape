import { db } from "../../src/lib/db";
import { test, expect, openTool, upload } from "./fixtures";
import ExcelJS from "exceljs";

test("Finance imports TSV and XLSX, approves plans and spend, and blocks close until evidence is recorded", async ({ workspace: w, signIn }) => {
  const member = await signIn(w.worker), admin = await signIn(w.finance);
  const period = "2026-11";
  const view = async (name: string) => {
    await admin.getByRole("navigation", { name: "Finance tools", exact: true }).getByRole("link", { name, exact: true }).click();
    await expect(admin.getByRole("heading", { name, level: 2, exact: true })).toBeVisible();
  };
  await openTool(member, "Budget planner", w.money.name);
  await member.getByLabel("Period", { exact: true }).fill(period);
  await member.getByRole("button", { name: "Show period", exact: true }).click();
  await member.getByLabel("Version name", { exact: true }).fill(`Budget ${w.suffix}`);
  await member.getByLabel("Plan file", { exact: true }).setInputFiles(upload("budget.tsv",
    `period\taccount\tcost_center\tamount\n${period}\tTRAVEL\tOPS\t500\n${period}\tCASH\tOPS\t-500`));
  await member.getByRole("button", { name: "Create draft", exact: true }).click();
  await member.getByRole("button", { name: "Submit for approval", exact: true }).click();
  await expect(member.getByRole("button", { name: "Approve version", exact: true })).toHaveCount(0);
  await admin.goto(member.url());
  await admin.getByRole("button", { name: "Approve version", exact: true }).click();
  await expect(admin.getByRole("listitem").getByText("approved", { exact: true })).toBeVisible();
  await view("Budget vs actuals");
  const ledger = upload("ledger.tsv", `journal\tperiod\taccount\tcost_center\tdescription\tdebit\tcredit\nTEST-J1\t${period}\tTRAVEL\tOPS\tFictional travel\t100\t0\nTEST-J1\t${period}\tCASH\tOPS\tFictional cash\t0\t100`);
  await admin.getByLabel("Ledger file", { exact: true }).setInputFiles(ledger);
  await admin.getByRole("button", { name: "Import ledger file", exact: true }).click();
  await expect(admin.getByText("Imported 2 lines into the ledger.", { exact: true })).toBeVisible();
  await admin.getByLabel("Ledger file", { exact: true }).setInputFiles(ledger);
  await admin.getByRole("button", { name: "Import ledger file", exact: true }).click();
  await expect(admin.getByText(/journal reference.*already been imported/)).toBeVisible();
  await member.goto(admin.url());
  await expect(member.getByLabel("Ledger file", { exact: true })).toHaveCount(0);
  await view("Reforecast");
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Forecast").addRows([["period", "account", "cost_center", "amount"],
    [period, "TRAVEL", "OPS", 450], [period, "CASH", "OPS", -450]]);
  await admin.getByLabel("Version name", { exact: true }).fill(`Forecast ${w.suffix}`);
  await admin.getByLabel("Plan file", { exact: true }).setInputFiles({ name: "forecast.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await admin.getByRole("button", { name: "Create draft", exact: true }).click();
  await admin.getByRole("button", { name: "Submit for approval", exact: true }).click();
  await admin.getByRole("button", { name: "Approve version", exact: true }).click();
  await view("Spend requests");
  await member.goto(admin.url());
  await member.getByLabel("Title", { exact: true }).fill("Fictional travel request");
  await member.getByLabel("Account", { exact: true }).fill("TRAVEL");
  await member.getByLabel("Cost centre", { exact: true }).fill("OPS");
  await member.getByLabel("Amount", { exact: true }).fill("100");
  await member.getByLabel("Reason", { exact: true }).fill("Fictional travel approved by the browser test.");
  await member.getByRole("button", { name: "Submit for review", exact: true }).click();
  await expect(member.getByText("Fictional travel request", { exact: true })).toBeVisible();
  await admin.reload();
  const decision = admin.locator("form").filter({ has: admin.getByRole("button", { name: "Record decision", exact: true }) });
  await decision.getByRole("combobox", { name: "Decision", exact: true }).selectOption("approved");
  await decision.getByLabel("Reason", { exact: true }).fill("Reviewed against the approved budget.");
  await decision.getByRole("button", { name: "Record decision", exact: true }).click();
  await admin.getByLabel("Journal reference", { exact: true }).fill("TEST-J1");
  await admin.getByRole("button", { name: "Match ledger journal", exact: true }).click();
  await expect(admin.getByText("TEST-J1", { exact: false }).first()).toBeVisible();
  await view("Month-end review");
  await admin.getByLabel("Account", { exact: true }).fill("TRAVEL");
  await admin.getByLabel("Cost centre", { exact: true }).fill("OPS");
  await admin.getByLabel("Explanation", { exact: true }).fill("Check the fictional travel variance before closing.");
  await admin.getByRole("button", { name: "Save explanation", exact: true }).click();
  const note = "Reviewed synthetic month-end records and evidence.";
  await admin.getByLabel("Sign-off note", { exact: true }).fill(note);
  await expect(admin.getByRole("button", { name: "Sign off month", exact: true })).toBeDisabled();
  await expect(admin.getByText("Resolve open variances (1)")).toBeVisible();
  await expect(admin.getByLabel("Sign-off note", { exact: true })).toHaveValue(note);
  await admin.getByLabel("Resolution evidence", { exact: true }).fill("Confirmed the travel journal against the synthetic source.");
  await admin.getByRole("button", { name: "Resolve with evidence", exact: true }).click();
  await expect(admin.getByText("Ready for sign-off")).toBeVisible();
  await expect(admin.getByText(/Resolve open variances/)).toHaveCount(0);
  await expect(admin.getByLabel("Sign-off note", { exact: true })).toHaveValue(note);
  await admin.getByRole("button", { name: "Sign off month", exact: true }).click();
  await expect(admin.getByText(new RegExp(`${period} signed off by`))).toBeVisible();
  await expect(admin.getByRole("button", { name: "Sign off month", exact: true })).toHaveCount(0);
});

test("Financial reports classify postings, export both formats and respect department access", async ({workspace:w,signIn}) => {
  const admin=await signIn(w.finance), member=await signIn(w.worker), outsider=await signIn(w.outsider);
  await openTool(admin,"Budget vs actuals",w.money.name);
  const file = upload("source.csv", "journal,period,account,cost_center,description,debit,credit\n"+
    "SALE,2026-11,100,OPS,Receipt,425.50,0\nSALE,2026-11,400,OPS,Revenue,0,425.50\n"+
    "PAY,2026-11,500,OPS,Payroll,125.25,0\nPAY,2026-11,100,OPS,Payment,0,125.25");
  await admin.getByLabel("Ledger file",{exact:true}).setInputFiles(file);
  await admin.getByRole("button",{name:"Import ledger file",exact:true}).click();
  await expect(admin.getByText("Imported 4 lines into the ledger.")).toBeVisible();
  await openTool(admin,"Financial reports",w.money.name);
  await expect(admin.getByRole("region",{name:"Trial balance"})).toContainText("550.75");
  const run=async (kind:string,title:string)=>{
    await admin.getByRole("combobox",{name:"Report",exact:true}).selectOption(kind);
    await admin.getByRole("button",{name:"Run report"}).click();
    await expect(admin.getByRole("heading",{name:title,exact:true})).toBeVisible();
  };
  await run("profit","Profit and loss");
  await expect(admin.getByRole("status").filter({hasText:"Classify"})).toBeVisible();
  await expect(admin.getByRole("link",{name:"Excel",exact:true})).toHaveCount(0);
  await admin.getByText(/Reporting accounts ·/).click();
  for (const [account,category,label] of [["100","cash","Bank"],["400","income","Sales"],["500","expense","Wages"]]) {
    await admin.getByLabel("Display name "+account,{exact:true}).fill(label);
    await admin.getByLabel("Class "+account,{exact:true}).selectOption(category);
    if (category!=="cash") await admin.getByLabel("Cash flow "+account,{exact:true}).selectOption("operating");
  }
  await admin.getByLabel("Group 500",{exact:true}).fill("People");
  await admin.getByLabel("Subgroup 500",{exact:true}).fill("Salaries");
  await admin.getByRole("button",{name:"Save classifications"}).click();
  const profit=admin.getByRole("region",{name:"Profit and loss"});
  await expect(profit).toContainText("Salaries");
  await expect(profit.getByRole("row").filter({hasText:"Net profit"})).toContainText("300.25");
  await member.goto(admin.url());
  await expect(member.getByText(/Reporting accounts ·/)).toHaveCount(0);
  for (const [format,signature] of [["Excel","PK"],["PDF","%PDF-"]]) {
    const link=member.getByRole("link",{name:format,exact:true});
    const endpoint=(await link.getAttribute("href"))!;
    const response=await member.request.get(endpoint);
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect((await response.body()).subarray(0,signature.length).toString()).toEqual(signature);
    expect((await outsider.request.get(endpoint)).status()).toBe(404);
    expect((await member.request.get(endpoint+"&period=2026-01")).status()).toBe(400);
  }
  await outsider.goto(member.url());
  await expect(outsider.getByRole("heading",{name:"Page unavailable"})).toBeVisible();
  await run("cash","Cash flow");
  await expect(admin.getByRole("region",{name:"Cash flow"})).toContainText("300.25");
  await run("balance","Balance sheet");
  await expect(admin.getByRole("row").filter({hasText:"Liabilities and equity"})).toContainText("300.25");
  await run("ledger","General ledger balances");
  await admin.setViewportSize({width:375,height:812});
  expect(await admin.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  await admin.getByRole("link",{name:"500 · Wages"}).click();
  await expect(admin.getByRole("region",{name:"Matching ledger postings"})).toContainText("PAY");
});

test("Tools guides an older Finance installation to the GL without granting access", async ({ workspace: w, signIn }) => {
  db().prepare("DELETE FROM module_tools WHERE domain_id = ? AND tool_id = 'finance-reports'").run(w.money.id);
  const admin = await signIn(w.finance), member = await signIn(w.worker), outsider = await signIn(w.outsider);
  const reports = `/finance/${w.money.id}?view=reports&report=ledger`;
  await outsider.goto("/tools?q=GL+report");
  await expect(outsider.getByRole("heading", { name: "No matching tools" })).toBeVisible();
  await member.goto(reports);
  await expect(member.getByRole("heading", { name: "Page unavailable" })).toBeVisible();
  await member.goto("/tools?q=gl");
  await expect(member.getByText(/Ask a department admin to enable general ledger/)).toBeVisible();
  await expect(member.getByRole("link", { name: "Set up reports" })).toHaveCount(0);
  await member.getByRole("link", { name: "View postings" }).click();
  await expect(member.getByRole("heading", { name: "Ledger postings", exact: true })).toBeVisible();
  await admin.setViewportSize({ width: 1440, height: 900 });
  await admin.goto("/tools");
  await expect(admin.getByText("Setup needed")).toBeVisible();
  await expect(admin.getByRole("link", { name: "General ledger (GL)" })).toHaveCount(0);
  await admin.getByRole("link", { name: "Set up reports" }).click();
  await expect(admin.getByText("Missing tools · Financial reports")).toBeVisible();
  await admin.getByRole("button", { name: "Add missing tools" }).click();
  await admin.getByRole("link", { name: "Open general ledger" }).click();
  await expect(admin.getByRole("combobox", { name: "Report", exact: true })).toHaveValue("ledger");
  await expect(admin.getByText("No ledger entries yet")).toBeVisible();
  await member.goto(reports);
  await expect(member.getByText(/Ask a department admin to import a journal/)).toBeVisible();
  await expect(member.getByRole("link", { name: "Import general ledger" })).toHaveCount(0);
  await admin.getByRole("link", { name: "Import general ledger", exact: true }).click();
  await expect(admin.getByLabel("Ledger file", { exact: true })).toBeInViewport();
  await admin.getByLabel("Ledger file", { exact: true }).setInputFiles(upload("sample.csv",
    "journal,period,account,cost_center,description,debit,credit\nJ1,2026-11,100,OPS,Receipt,425,0\nJ1,2026-11,400,OPS,Revenue,0,425"));
  await admin.getByRole("button", { name: "Import ledger file", exact: true }).click();
  await expect(admin.getByText("Imported 2 lines into the ledger.")).toBeVisible();
  await admin.goto("/tools");
  await member.setViewportSize({ width: 360, height: 780 });
  await member.goto("/tools");
  const search = member.getByRole("searchbox", { name: "Search tools" });
  await search.fill("GL report");
  await search.press("Enter");
  await expect(member.getByText("1 tool found")).toBeVisible();
  await expect(member.getByText("Setup needed")).toHaveCount(0);
  expect(await member.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await member.getByRole("link", { name: "General ledger (GL)" }).click();
  await expect(member.getByRole("region", { name: "General ledger balances" })).toContainText("425.00");
  await expect(member.getByRole("link", { name: "← Tools", exact: true })).toHaveAttribute("href", "/tools?q=GL+report");
  await expect(member.getByRole("link", { name: "Import general ledger" })).toHaveCount(0);
  await admin.goto(reports + "&start=2026-10&period=2026-10");
  await admin.getByRole("link", { name: "Show latest month and all cost centres" }).click();
  await expect(admin.getByRole("region", { name: "General ledger balances" })).toContainText("425.00");
  await admin.getByRole("link", { name: "Budget vs actuals", exact: true }).click();
  await admin.getByRole("link", { name: "Open general ledger balances" }).click();
  await expect(admin.getByRole("combobox", { name: "Report", exact: true })).toHaveValue("ledger");
});

test("Report account links retain the month range and cost centre across journal review", async ({ workspace: w, signIn }) => {
  const { importLedger } = await import("../../src/lib/finance");
  importLedger(w.finance, w.money.id, "range.csv", [
    "journal,period,account,cost_center,description,debit,credit",
    "A,2026-10,500,OPS,October charge,10,0", "A,2026-10,100,OPS,October credit,0,10",
    "B,2026-11,500,OPS,November charge,20,0", "B,2026-11,100,OPS,November credit,0,20",
    "C,2026-11,500,HR,Other charge,40,0", "C,2026-11,100,HR,Other credit,0,40",
  ].join("\n"));
  const page = await signIn(w.worker);
  await page.goto(`/finance/${w.money.id}?view=reports&report=ledger&start=2026-10&period=2026-11&center=OPS`);
  await page.getByRole("link", { name: /^500/ }).click();
  const rows = page.getByRole("region", { name: "Matching ledger postings" });
  await expect(rows).toContainText("October charge");
  await expect(rows).toContainText("November charge");
  await expect(rows).not.toContainText("Other charge");
  await rows.getByRole("button", { name: "View journal A" }).click();
  await expect(rows).toContainText("October credit");
  await expect(rows).not.toContainText("November charge");
  await page.getByRole("button", { name: "View scoped postings" }).click();
  await expect(rows).toContainText("November charge");
  await expect(rows).not.toContainText("October credit");
});

test("Mobile comparison carries the posting into review and stale sign-off keeps the draft", async ({workspace:w,signIn}) => {
  const { importLedger, createFinanceVersion, submitFinanceVersion, approveFinanceVersion, addVariance } = await import("../../src/lib/finance");
  const id = w.money.id, period = "2026-11";
  importLedger(w.finance, id, "travel.csv", [
    "journal,period,account,cost_center,description,debit,credit",
    "TR-102,2026-11,Travel,OPS,Change fee,250,0", "TR-102,2026-11,Bank,OPS,Payment,0,250",
    "TR-103,2026-11,Travel,HR,Other flight,400,0", "TR-103,2026-11,Bank,HR,Other payment,0,400",
  ].join("\n"));
  const plan = createFinanceVersion(w.worker, id, "budget", "November", "period,account,cost_center,amount\n2026-11,Travel,OPS,100");
  submitFinanceVersion(w.worker, id, plan.id);
  approveFinanceVersion(w.finance, id, plan.id);
  const member = await signIn(w.worker), admin = await signIn(w.finance);
  await openTool(admin, "Month-end review", w.money.name);
  const sign = admin.getByRole("button", { name: "Sign off month" });
  const note = admin.getByLabel("Sign-off note");
  await expect(sign).toBeEnabled();
  await note.fill("Keep this note through review.");
  await member.setViewportSize({ width: 375, height: 812 });
  await member.getByRole("link", { name: /Browse tools/ }).click();
  await member.getByRole("link", { name: `Budget vs actuals in ${w.money.name}`, exact: true }).click();
  const table = member.getByRole("region", { name: "Budget and actuals comparison" });
  const travel = table.locator("tbody tr").filter({hasText:"Travel"}).filter({hasText:"OPS"});
  await expect(travel).toContainText("150.00");
  expect(await table.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await travel.locator('td[data-label="Variance"]').click();
  const rows = member.getByRole("region", { name: "Matching ledger postings" });
  await expect(rows).not.toContainText("Other flight");
  await rows.getByRole("cell", {name:"Change fee",exact:true}).click();
  await expect(rows).toContainText("Payment");
  await rows.locator("tr").filter({hasText:"Change fee"}).getByText("Explain variance").click();
  const account = member.getByLabel("Account", {exact:true});
  await expect(account).toHaveValue("Travel");
  await expect(member.getByLabel("Cost centre", {exact:true})).toHaveValue("OPS");
  await expect(member.getByLabel("Journal reference (optional)")).toHaveValue("TR-102");
  await member.getByLabel("Explanation", {exact:true}).fill("Confirm the change fee.");
  await account.fill("Travle");
  await expect(member.getByRole("checkbox", {name:/unmatched/})).toBeVisible();
  await member.getByRole("button", {name:"Save explanation"}).click();
  await expect(member.getByText("No variance explanations for this period.")).toBeVisible();
  await account.fill("Travel");
  await member.getByRole("button", {name:"Save explanation"}).click();
  await member.getByRole("link", {name:"View journal TR-102"}).click();
  await expect(rows).toContainText("Payment");
  addVariance(w.worker, id, {period, account:"Travel", costCenter:"HR", note:"Check other flight"});
  await sign.click();
  await expect(admin.getByText("Resolve open variances (2)")).toBeVisible();
  await expect(sign).toBeDisabled();
  for (const remaining of [1,0]) {
    await admin.getByLabel("Resolution evidence").first().fill("Checked the journal.");
    await admin.getByRole("button", {name:"Resolve with evidence"}).first().click();
    await expect(admin.getByText(remaining ? "Resolve open variances (1)" : "Ready for sign-off")).toBeVisible();
    await expect(note).toHaveValue("Keep this note through review.");
  }
  await expect(admin.getByText(/Resolve open variances/)).toHaveCount(0);
  await expect(sign).toBeEnabled();
});

test("Cost breakdown drills from a team to a journal, returns to the same report and switches to expense categories", async ({workspace:w,signIn}) => {
  const {importLedger} = await import("../../src/lib/finance");
  const {saveReportingAccounts} = await import("../../src/lib/finance-reports");
  importLedger(w.finance,w.money.id,"ledger.csv",[
    "journal,period,account,cost_center,description,debit,credit",
    "A,2026-10,500,OPS,First trip,12000,0","A,2026-10,100,OPS,Payment,0,12000",
    "B,2026-11,500,OPS,Refund,0,25","B,2026-11,100,OPS,Receipt,25,0",
    "C,2026-11,500,HR,Other trip,40,0","C,2026-11,100,HR,Payment,0,40",
  ].join("\n"));
  saveReportingAccounts(w.finance,w.money.id,{revision:0,changes:[
    {account:"500",label:"Travel",category:"expense",group:"Operating costs",subgroup:"",activity:"operating"},
    {account:"100",label:"Bank",category:"cash",group:"",subgroup:"",activity:""},
  ]});
  const admin = await signIn(w.finance), member = await signIn(w.worker), outsider = await signIn(w.outsider);
  await admin.goto("/tools?q=cost+breakdown");
  await admin.getByRole("link",{name:"Cost breakdown",exact:true}).click();
  await admin.getByLabel("From month").fill("2026-10");
  await admin.getByRole("button",{name:"Run report"}).click();
  await expect(admin.getByText("Unassigned division")).toBeVisible();
  await admin.getByText(/Cost centres ·/).click();
  await admin.getByLabel("Cost centre name OPS").fill("Operations");
  await admin.getByLabel("Team OPS").fill("Field services");
  await admin.getByRole("button",{name:"Save classifications"}).click();
  await expect(admin.getByText(/each team needs a division/)).toBeVisible();
  await expect(admin.getByLabel("Team OPS")).toHaveValue("Field services");
  await admin.getByLabel("Division OPS").fill("East");
  await admin.getByRole("button",{name:"Save classifications"}).click();
  await expect(admin.getByRole("button",{name:"East",exact:true})).toBeVisible();
  await member.goto(admin.url());
  await expect(member.getByText(/Cost centres ·/)).toHaveCount(0);
  await member.setViewportSize({width:375,height:812});
  const region = member.getByRole("region",{name:"Cost breakdown"});
  await member.getByRole("button",{name:"Collapse all"}).click();
  await expect(region.getByRole("link")).toHaveCount(0);
  for (const name of ["East","Field services","OPS · Operations"]) {
    const button = region.getByRole("button",{name,exact:true});
    if (name === "East") await region.getByRole("row").filter({has:member.getByRole("button",{name,exact:true})}).locator("td").last().click();
    else await button.press("Enter");
    await expect(button).toHaveAttribute("aria-expanded","true");
  }
  const total = region.getByRole("row").filter({hasText:"Total expenses"});
  await expect(total).toContainText("12,015.00");
  expect(await region.evaluate(el=>el.scrollWidth<=el.clientWidth && document.body.scrollWidth<=innerWidth)).toBe(true);
  expect(await total.locator("td").last().evaluate(el=>el.clientWidth>80 && el.clientHeight<80)).toBe(true);
  await region.getByRole("row").filter({hasText:"500 · Travel"}).locator("td").first().click();
  const postings = member.getByRole("region",{name:"Matching ledger postings"});
  await expect(postings).toContainText("First trip");
  await expect(postings).toContainText("Refund");
  await expect(postings).not.toContainText("Other trip");
  await postings.getByRole("button",{name:"View journal A"}).click();
  await expect(postings).toContainText("Payment");
  await member.getByRole("link",{name:"Back to report"}).click();
  await expect(total).toContainText("12,015.00");
  await member.getByRole("link",{name:"By expense category"}).click();
  await expect(region.getByRole("button",{name:"Operating costs"})).toBeVisible();
  await expect(region.getByRole("link",{name:"OPS · Operations"})).toBeVisible();
  await expect(total).toContainText("12,015.00");
  const pdf = await member.getByRole("link",{name:"PDF",exact:true}).getAttribute("href");
  expect(pdf).toContain("breakdown=category");
  expect((await member.request.get(pdf!)).status()).toBe(200);
  expect((await outsider.request.get(pdf!)).status()).toBe(404);
  await member.getByRole("link",{name:"By organisation"}).click();
  await expect(region.getByRole("button",{name:"East",exact:true})).toBeVisible();
  await member.getByLabel("Account version").selectOption("1");
  await member.getByRole("button",{name:"Run report"}).click();
  await expect(region.getByText("East")).toHaveCount(0);
  await expect(region.getByText("Unassigned division")).toBeVisible();
  await expect(total).toContainText("12,015.00");
});

test("Executive dashboard compares months and drills to an expense journal on mobile", async ({workspace:w,signIn}) => {
  const {importLedger,createFinanceVersion,submitFinanceVersion,approveFinanceVersion,signClose} = await import("../../src/lib/finance");
  const {saveReportingAccounts} = await import("../../src/lib/finance-reports");
  const id = w.money.id;
  importLedger(w.finance,id,"months.csv",[
    "journal,period,account,cost_center,description,debit,credit",
    "OCT,2026-10,500,OPS,Earlier journey,80,0","OCT,2026-10,100,OPS,Payment,0,80",
    "NOV,2026-11,500,OPS,Current journey,125,0","NOV,2026-11,100,OPS,Payment,0,125",
  ].join("\n"));
  const plan = createFinanceVersion(w.worker,id,"budget","Operating plan",
    "period,account,cost_center,amount\n2026-10,500,OPS,100\n2026-11,500,OPS,100");
  submitFinanceVersion(w.worker,id,plan.id);
  approveFinanceVersion(w.finance,id,plan.id);
  signClose(w.finance,id,"2026-10","October reviewed");
  saveReportingAccounts(w.finance,id,{revision:0,changes:[
    {account:"500",label:"Travel",category:"expense",group:"Operations",subgroup:"",activity:"operating"},
    {account:"100",label:"Bank",category:"cash",group:"",subgroup:"",activity:""},
  ],centers:[{center:"OPS",label:"Field",division:"East",team:"Delivery"}]});
  const member = await signIn(w.worker), outsider = await signIn(w.outsider);
  await member.goto("/tools?q=executive+dashboard");
  await member.getByRole("link",{name:"Executive dashboard",exact:true}).click();
  const overview = member.getByRole("region",{name:"Expense overview"});
  await expect(overview).toContainText("25.0% over budget");
  await expect(overview.getByRole("link")).toHaveCount(6);
  await member.setViewportSize({width:375,height:812});
  expect(await overview.evaluate(el=>el.scrollWidth<=el.clientWidth && document.body.scrollWidth<=innerWidth)).toBe(true);
  await overview.getByRole("link",{name:/Oct 2026/}).press("Enter");
  await expect(overview).toContainText("Recorded at sign-off");
  await expect(overview).toContainText("20.0% under budget");
  await member.getByRole("link",{name:"By expense category"}).click();
  const detail = member.getByRole("region",{name:"Executive dashboard"});
  await detail.getByRole("button",{name:"500 · Travel"}).click();
  await detail.getByRole("link",{name:"OPS · Field"}).click();
  const entries = member.getByRole("region",{name:"Matching ledger postings"});
  await expect(entries).toContainText("Earlier journey");
  await expect(entries).not.toContainText("Current journey");
  await entries.getByRole("button",{name:"View journal OCT"}).click();
  await expect(entries).toContainText("Payment");
  await member.getByRole("link",{name:"Back to report"}).click();
  await expect(overview).toContainText("20.0% under budget");
  await expect(detail.getByRole("button",{name:"500 · Travel"})).toBeVisible();
  const pdf = await member.getByRole("link",{name:"PDF",exact:true}).getAttribute("href");
  expect((await member.request.get(pdf!)).status()).toBe(200);
  expect((await outsider.request.get(pdf!)).status()).toBe(404);
  await outsider.goto(member.url());
  await expect(outsider.getByRole("heading",{name:"Page unavailable"})).toBeVisible();
});

test("Dashboard object previews and versions layouts, then refreshes postings without changing the layout", async ({workspace:w,signIn})=>{
  const {importLedger} = await import("../../src/lib/finance");
  const {saveReportingAccounts} = await import("../../src/lib/finance-reports");
  const id=w.money.id;
  const post=(journal:string,amount:number)=>importLedger(w.finance,id,journal+".csv",[
    "journal,period,account,cost_center,description,debit,credit",
    [journal,"2026-11","500","OPS","Travel",amount,0].join(","),
    [journal,"2026-11","100","OPS","Bank",0,amount].join(","),
  ].join("\n"));
  post("FIRST",100);
  saveReportingAccounts(w.finance,id,{revision:0,changes:[
    {account:"500",label:"Travel",category:"expense",group:"Operations",subgroup:"",activity:"operating"},
    {account:"100",label:"Bank",category:"cash",group:"",subgroup:"",activity:""},
  ]});
  const admin=await signIn(w.finance), member=await signIn(w.worker), outsider=await signIn(w.outsider), other=await signIn(w.owner);
  const openObject=async(page:typeof admin)=>{
    await page.goto("/objects?q=dashboard");
    await page.getByRole("link",{name:"Executive dashboard in "+w.money.name,exact:true}).click();
    await expect(page).toHaveURL(new RegExp("/finance/"+id+"\\?"));
    await expect(page.getByRole("heading",{name:"Executive dashboard",exact:true})).toBeVisible();
  };
  await openObject(admin);
  await openObject(member);
  await openObject(other);
  await outsider.goto("/objects?q=dashboard");
  await expect(outsider.getByText("Executive dashboard",{exact:true})).toHaveCount(0);
  await expect(member.getByRole("button",{name:"Edit dashboard"})).toHaveCount(0);
  const edit=admin.getByRole("button",{name:"Edit dashboard"});
  const publish=admin.getByRole("button",{name:"Publish dashboard"});
  await other.getByRole("button",{name:"Edit dashboard"}).click();
  await other.getByLabel("Dashboard title").fill("Stale layout");
  await admin.setViewportSize({width:375,height:812});
  await edit.click();
  await admin.getByLabel("Dashboard title").fill("Discard me");
  await admin.getByRole("button",{name:"Cancel",exact:true}).click();
  await expect(admin.getByRole("heading",{name:"Executive dashboard"})).toBeVisible();
  await edit.click();
  await admin.getByLabel("Dashboard title").fill("Leadership review");
  await admin.getByRole("checkbox",{name:"Largest variances"}).check();
  await admin.getByRole("button",{name:"Move Largest variances up"}).click();
  await admin.getByLabel("Trend length").selectOption("3");
  await admin.getByLabel("Trend display").selectOption("table");
  await admin.getByLabel("Default grouping").selectOption("category");
  await expect(admin.getByText("Preview · Unsaved layout",{exact:false})).toBeVisible();
  await expect(admin.getByRole("heading",{name:"Leadership review"})).toBeVisible();
  await expect(admin.getByRole("link",{name:"Excel",exact:true})).toHaveCount(0);
  expect(await admin.evaluate(()=>document.body.scrollWidth<=innerWidth)).toBe(true);
  await member.reload();
  await expect(member.getByRole("heading",{name:"Executive dashboard"})).toBeVisible();
  await publish.click();
  await expect(admin.getByText("Published layout v1.")).toBeVisible();
  await other.getByRole("button",{name:"Publish dashboard"}).click();
  await expect(other.getByText(/The layout has changed/)).toBeVisible();
  await expect(other.getByLabel("Dashboard title")).toHaveValue("Stale layout");
  const refresh=member.getByRole("button",{name:"Refresh data"});
  await refresh.click();
  const heading=member.getByRole("heading",{name:"Leadership review"});
  await expect(heading).toBeVisible();
  const overview=member.getByRole("region",{name:"Expense overview"});
  await expect(overview.getByRole("link")).toHaveCount(3);
  await expect(overview.getByRole("heading").first()).toHaveText("Largest variances");
  await expect(overview).toContainText("100.00");
  await expect(member.getByRole("link",{name:"By expense category"})).toHaveAttribute("aria-current","page");
  post("SECOND",35);
  await refresh.click();
  await expect(overview).toContainText("135.00");
  await expect(heading).toBeVisible();
  await expect(member.getByText(/Layout v1/)).toBeVisible();
  await edit.click();
  await admin.getByLabel("Restore layout").selectOption("0");
  await publish.click();
  await expect(admin.getByText("Published layout v2.")).toBeVisible();
  await refresh.click();
  await expect(member.getByRole("heading",{name:"Executive dashboard"})).toBeVisible();
  await expect(overview).toContainText("135.00");
});
