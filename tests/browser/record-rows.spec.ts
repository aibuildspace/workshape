import { test, expect } from "./fixtures";
import { saveDepartmentMap } from "../../src/lib/department-process-maps";
import { importMapMarkdown } from "../../src/lib/map-markdown";
import { createDirectoryPerson } from "../../src/lib/organisation";
import { saveDefinition } from "../../src/lib/workflow";

test("people rows open the matching employee and chart controls remain independent", async ({workspace:w, signIn}) => {
  createDirectoryPerson(w.owner, {name:"Direct report",jobTitle:"",department:"",managerId:w.manager.id,isManager:false});
  const owner = await signIn(w.owner);
  await owner.goto("/accounts");
  const account = owner.getByRole("row").filter({has:owner.getByRole("link",{name:w.manager.name, exact:true})});
  await account.getByRole("cell",{name:"Manager",exact:true}).click();
  await expect(owner).toHaveURL("/objects/employees?person="+w.manager.id);
  const reader = await signIn(w.worker);
  await reader.goto("/tools/organisation-chart");
  const card = reader.locator(".org-person-card").filter({hasText:w.manager.name});
  await card.getByRole("button").click();
  await expect(card.getByRole("button")).toHaveAttribute("aria-expanded","false");
  await reader.getByRole("button",{name:"List",exact:true}).click();
  await reader.getByRole("row").filter({hasText:w.worker.name}).locator("td").last().click();
  await expect(reader).toHaveURL("/objects/employees?person="+w.worker.id);
  await expect(reader.getByRole("button",{name:"Save employee record"})).toHaveCount(0);
});

test("department maps, app ownership and process health open from the row", async ({workspace:w, signIn}) => {
  const page = await signIn(w.owner);
  const title = "Row navigation " + w.suffix;
  const app = saveDefinition(w.owner, {id:null,revision:0,ownerId:w.owner.id,hrReviewerId:"",questions:[],
    draft:{name:title,purpose:"Check record navigation.",escalation:null,
      fields:[{key:"notes",label:"Notes",type:"text",required:true,options:[]}] }}, false, w.people.id);
  const map = saveDepartmentMap(w.hr, w.people.id, null, 0, importMapMarkdown("# Intake review\n- Receive\n- Review\n- Finish", "entry.md"));
  await page.goto("/accounts");
  await page.locator(".ownership-table tbody tr").filter({hasText:title}).locator("td").last().click();
  await expect(page).toHaveURL("/processes/"+app.id+"/edit");
  const member = await signIn(w.worker);
  await member.goto("/modules/"+w.people.id+"?view=processes");
  await member.getByRole("row").filter({hasText:"Intake review"}).getByText("Draft",{exact:true}).click();
  await expect(member).toHaveURL(new RegExp("/modules/"+w.people.id+"/maps/"+map.id));
  if (process.env.WORKSHAPE_SHOW_MANAGEMENT === "1") {
    await page.goto("/manage");
    const row = page.getByRole("row").filter({hasText:title});
    await row.locator("td").nth(1).click();
    await expect(page).toHaveURL("/manage/"+app.id);
    await page.goBack();
    await row.getByRole("link",{name:"Draft not published"}).click();
    await expect(page).toHaveURL("/processes/"+app.id+"/edit?from=manage");
  }
});

test("clicking the review column opens the corresponding regression run", async ({workspace:w, signIn}) => {
  const { db } = await import("../../src/lib/db");
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db().prepare(`INSERT INTO ai_chat_benchmarks
    (id, actor_id, model, prompt_version, suite_version, guidance, started_at, completed_at, results_json)
    VALUES (?, ?, 'sample-model', 'chat-v4', 'chat-regression-v1:fixture', 'accuracy', ?, ?, '[]')`)
    .run(id, w.owner.id, now, now);
  const page = await signIn(w.owner);
  await page.goto("/ai-activity?view=evaluations&suite=regression&historyPage=1");
  await page.getByRole("region",{name:"Regression runs"}).getByText("Awaiting review").click();
  await expect(page).toHaveURL(new RegExp("run=" + id));
});
