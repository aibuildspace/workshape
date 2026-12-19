import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { saveAiApiKey } from "../../src/lib/ai-provider";
import { db } from "../../src/lib/db";
import { readDepartmentMap, saveDepartmentMap } from "../../src/lib/department-process-maps";
import { importMapMarkdown } from "../../src/lib/map-markdown";
import { saveDefinition, setDomainMember } from "../../src/lib/workflow";
import { test, expect, upload } from "./fixtures";

test("Processes creates, edits and reimports Markdown maps with department access", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Processes", exact: true }).click();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const title = page.getByLabel("Process name", { exact: true });
  const name = "Visitor pass";
  await button("Document as-is").click();
  await expect(page.getByLabel("Describe a process")).toHaveValue("# Current process\n- ");
  await page.getByLabel("Describe a process").fill("# Visitor pass\n1. Receive request\n2. Print badge\n3. Collect badge");
  await button("Open outline").click();
  await page.getByRole("dialog").getByRole("button", { name: w.people.name }).click();
  await expect(title).toHaveValue(name);
  await expect(button("Approve for AI context")).toHaveCount(0);
  await expect(page.getByLabel("Label for Print badge")).toBeVisible();
  await expect(button("Files")).toHaveAttribute("aria-pressed", "false");
  await expect(button("Improve with AI")).toHaveCount(0);
  await button("Files").click();
  // Opening the file pane should keep the last step in view.
  await expect(page.getByLabel("Label for Collect badge")).toBeInViewport({ ratio: 1 });
  const step = button("Focus step 2 · Print badge");
  await step.click();
  await expect(step).toHaveAttribute("aria-current", "step");
  await expect(button("Reset to 100%")).toHaveText("100%");
  await button("Edit step 2 · Print badge").click();
  await expect(page.getByRole("dialog", { name: "Box settings" })).toBeVisible();
  await button("Close box settings").click();
  await button("Source").click();
  await expect(page.getByLabel("Process files").locator("pre")).toContainText("### 2. Print badge");
  await button("Steps").click();
  await button("Reset to 100%").click();
  await expect(button("Reset to 100%")).toHaveText("100%");
  await button("Zoom out").click();
  await expect(button("Reset to 100%")).not.toHaveText("100%");
  await button("Fit map").click();
  await button("Save draft").click();
  await expect(page).toHaveURL(new RegExp(`/modules/${w.people.id}/maps/[0-9a-f-]+$`));
  const url = page.url(), id = url.split("/").at(-1)!;
  await button("Files").click();
  await button("notes.md").click();
  await button("Edit").click();
  const notes = page.getByLabel("Markdown notes");
  await notes.fill("## Business rules\n\nReturn the badge. <script>alert(1)</script>");
  await button("Preview").click();
  await expect(page.getByRole("heading", { name: "Business rules", exact: true })).toBeVisible();
  await expect(button("Download notes.md")).toBeDisabled();
  await page.keyboard.press("ControlOrMeta+s");
  await expect(button("Download notes.md")).toBeEnabled();
  await button("diagram.md").click();
  const downloading = page.waitForEvent("download");
  await button("Download diagram.md").click();
  const download = await downloading;
  const data = await readFile(await download.path(), "utf8");
  expect(data).toContain("flowchart LR");
  expect(data).toContain("Return the badge");
  expect(data).toBe(await readFile(join(process.env.WORKSHAPE_DB + ".maps", id, "diagram.md"), "utf8"));
  const fileUrl = `/api/department-map/${w.people.id}/files/diagram.md?mapId=${id}&revision=2`;
  const endpoint = `/api/department-map/${w.people.id}`;
  expect((await page.request.post(endpoint, { data: { action: "start" }, headers: { origin: "https://example.invalid" } })).status()).toBe(403);
  expect((await page.request.get(fileUrl.replace("revision=2", "revision=1"))).status()).toBe(409);
  expect((await page.request.get(fileUrl.replace("diagram.md", "arbitrary.md"))).status()).toBe(400);
  const outsider = await signIn(w.outsider);
  expect((await outsider.request.get(fileUrl)).status()).toBe(404);
  await outsider.goto("/maps");
  await expect(outsider.getByText(/need department membership/)).toBeVisible();
  await expect(outsider.getByRole("link", { name })).toHaveCount(0);
  const admin = await signIn(w.hr);
  await admin.goto(url);
  await admin.getByRole("button", { name: "Approve for AI context" }).click();
  await expect(admin.getByText("Approved v1", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/maps");
  await button("Show map library").click();
  await page.getByLabel("Search maps").fill("visitor");
  await page.getByRole("dialog", { name: "Map library" }).getByRole("link", { name }).click();
  await expect(button("Text view")).toHaveAttribute("aria-pressed", "true");
  await button("Files").click();
  await step.click();
  await expect(button("Canvas")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Reset to 100%")).toHaveText("100%");
  await button("Next step in outline").click();
  await expect(page.getByLabel("Jump to step").locator("option:checked")).toHaveText("Step 3 of 3");
  await expect(button("Next step in outline")).toBeDisabled();
  await button("Files").click();
  await button("notes.md").click();
  await expect(page.getByText(/Return the badge\./)).toBeVisible();
  await expect(page.locator(".map-doc-body script")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await page.goto("/maps");
  await page.getByLabel("Process scope").selectOption(w.ops.id);
  await page.getByLabel("Import Markdown file").setInputFiles(upload("diagram.md", data));
  await expect(title).toHaveValue(name);
  await expect(page.getByText("Unsaved draft")).toBeVisible();
  await title.fill("New pass");
  await button("Save draft").click();
  await expect(page).toHaveURL(new RegExp(`/modules/${w.ops.id}/maps/[0-9a-f-]+$`));
  await expect(page.getByText("Saved draft", { exact: true })).toBeVisible();
});

test("Ask Daywide keeps a map brief editable when AI is offline and never repeats it on refresh", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.worker);
  const description = "# Visitor entry\n- Check in\n- Issue a badge\n- Check out";
  // Restore a prior chat in a workspace whose provider has since been disabled.
  await page.evaluate(({ actorId, domainId, description }) => {
    sessionStorage.setItem(`workshape-ai-sidebar:${actorId}:v2`, JSON.stringify({ messages: [
      { role: "user", content: description },
      { role: "assistant", content: "Ready to draft.", createMap: { domainId, description } },
    ] }));
  }, { actorId: w.worker.id, domainId: w.people.id, description });
  await page.reload();
  await page.getByRole("link", { name: "Draft process" }).click();
  const composer = page.getByLabel("Describe a process");
  await expect(composer).toHaveValue(description);
  await expect(page.getByLabel("Process scope")).toHaveValue(w.people.id);
  await expect(page.getByText(/AI drafting is unavailable/)).toBeVisible();
  expect(page.url()).not.toContain("Visitor");
  await page.reload();
  await expect(composer).toHaveValue("");
  const response = await page.request.post(`/api/department-map/${w.people.id}/suggest`, {
    headers: { "x-workshape-chat-actor": w.outsider.id, origin: new URL(page.url()).origin },
    data: { description, mapId: null, revision: 0 },
  });
  expect(response.status()).toBe(409);
});

test("a form opens its exact map step, with accessible resources and a mobile text equivalent", async ({ workspace: w, signIn }) => {
  const app = saveDefinition(w.owner, { id: null, revision: 0, ownerId: w.owner.id, hrReviewerId: "", questions: [],
    draft: { name: "employee_onboarding", purpose: "Collect details before the start date.", escalation: null,
      fields: [{ key: "name", label: "Full name", type: "text", required: true, options: [] }] } }, true, w.people.id);
  const source = `app:${app.id}:v1`;
  const map = importMapMarkdown("# New hire journey\n- Offer accepted\n- Send details\n- Confirm time\n- Print badge\n- Check in\n- Verify access\n- Done", "entry.md");
  map.steps[1].sourceIds = [source];
  map.steps[5].sourceIds = [source, "object:employees", "tool:employee-lifecycle", "tool:payroll-handoff"];
  const saved = saveDepartmentMap(w.hr, w.people.id, null, 0, map);
  const mapUrl = `/modules/${w.people.id}/maps/${saved.id}`;
  const formUrl = `/processes/${app.id}/request`;
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Request forms", exact: true }).click();
  await page.getByRole("region", { name: w.people.name }).getByRole("link", { name: /Employee onboarding/ }).click();
  await expect(page).toHaveURL(`${formUrl}?from=app-register`);
  const references = page.getByRole("navigation", { name: "Linked process maps" });
  await expect(references.getByRole("link", { name: /New hire journey/ })).toHaveAttribute("href", mapUrl);
  await expect(references.getByText("Draft")).toBeVisible();
  await references.getByRole("button", { name: "2 linked steps" }).press("Enter");
  const open = page.waitForEvent("popup");
  await references.getByRole("link", { name: /Verify access/ }).click();
  const editor = await open;
  await expect(editor).toHaveURL(`${mapUrl}?step=step_6`);
  const resources = editor.getByRole("navigation", { name: "Resources for Verify access" });
  const checkStep = async () => {
    await expect(editor.getByLabel("Jump to step").locator("option:checked")).toHaveText("Step 6 of 7");
    await expect(editor.getByLabel("Label for Verify access")).toBeInViewport({ ratio: 1 });
    await expect(editor.getByRole("button", { name: "Reset to 100%" })).toHaveText("100%");
    await expect(resources.getByRole("link", { name: "Request form Employee onboarding" })).toHaveAttribute("href", formUrl);
    await expect(resources.getByRole("link", { name: "Tool Onboarding and offboarding" })).toHaveAttribute("href", `/hr/${w.people.id}`);
    await expect(resources.getByRole("link", { name: "Object Employee list" })).toHaveAttribute("href", `/objects/employees?module=${w.people.id}`);
    await expect(resources.getByRole("link")).toHaveCount(3);
    await expect(resources.getByText("Reference only")).toBeVisible();
    await expect(editor.getByRole("button", { name: "Show resources for Verify access" })).toContainText("Employee onboarding");
  };
  await checkStep();
  await editor.reload();
  await checkStep();
  await editor.setViewportSize({ width: 390, height: 844 });
  await editor.reload();
  await expect(editor.locator('.process-text-step[aria-current="step"]')).toBeInViewport();
  await expect(resources.getByRole("link", { name: /Employee onboarding/ })).toBeInViewport();
  const add = editor.getByRole("button", { name: "Insert step next to Verify access" });
  await add.click();
  await expect(editor.getByRole("button", { name: "Add after Verify access" })).toBeVisible();
  await add.click();
  expect(await editor.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await resources.getByRole("link", { name: /Employee onboarding/ }).click();
  await expect(editor).toHaveURL(formUrl);
  map.steps[5].sourceIds = [];
  saveDepartmentMap(w.hr, w.people.id, saved.id, 1, map);
  await page.reload();
  await expect(references.getByRole("link", { name: /Send details/ })).toHaveAttribute("href", `${mapUrl}?step=step_2`);
  await expect(references.getByRole("button")).toHaveCount(0);
  await editor.goto(`${mapUrl}?step=removed`);
  await expect(editor.getByText(/linked step is no longer/)).toBeVisible();
  setDomainMember(w.owner, w.people.id, w.worker.id, null);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Employee onboarding" })).toBeVisible();
  await expect(references).toHaveCount(0);
  await editor.goto(`${mapUrl}?step=step_2`);
  await expect(editor.getByRole("heading", { name: "Page unavailable" })).toBeVisible();
});

test("long process links stay editable by pointer and keyboard on the canvas, in Review and in Text view", async ({ workspace: w, signIn }) => {
  const from = "Complete Onboarding Process";
  const to = "End Onboarding Process";
  const map = importMapMarkdown(`# Onboarding\n- Offer accepted\n- ${from}\n- ${to}`, "entry.md");
  map.steps[1].kind = "decision";
  map.connections.push({ ...map.connections[1], label: "Manual check" });
  saveDepartmentMap(w.hr, w.people.id, null, 0, map);
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Processes", exact: true }).click();
  await page.getByRole("link", { name: "Onboarding", exact: true }).click();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const details = page.getByRole("region", { name: "Link details" });
  const condition = details.getByRole("textbox", { name: "Condition or handoff" });
  const checkPanel = async () => {
    await expect(condition).toBeFocused();
    await expect(details.getByText(from, { exact: true })).toBeVisible();
    await expect(details.getByText(to, { exact: true })).toBeVisible();
    await expect(button("Close link details")).toBeInViewport();
    expect(await details.evaluate((panel) => panel.scrollWidth <= panel.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
  };
  const firstPath = button(`${from} → ${to}`);
  const secondPath = button(`${from} → ${to} · Manual check`);
  await expect(secondPath.locator(".react-flow__edge-path")).toHaveCount(1);
  const path = await firstPath.locator(".react-flow__edge-path").getAttribute("d");
  expect(await secondPath.locator(".react-flow__edge-path").getAttribute("d")).not.toBe(path);
  await secondPath.getByText("Manual check").click();
  await checkPanel();
  await condition.press("Escape");
  await expect(secondPath).toBeFocused();
  await firstPath.press("Enter");
  await checkPanel();
  await expect(condition).toHaveAttribute("aria-invalid", "true");
  await condition.fill("manual check");
  await expect(details.getByText(/different condition/)).toBeVisible();
  await condition.fill("Automatic check");
  await expect(condition).toHaveAttribute("aria-invalid", "false");
  await condition.press("Enter");
  await expect(details).toBeHidden();
  await button("Undo last edit").click();
  await expect(firstPath).toHaveCount(1);
  await page.getByRole("button", { name: /^Review/ }).click();
  await page.getByRole("button", { name: /^Edit condition/ }).click();
  await checkPanel();
  await condition.fill("Automatic check");
  await button("Done").click();
  await button("Close review").click();

  await page.setViewportSize({ width: 320, height: 720 });
  await expect(button("Text view")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /End Onboarding Process · Automatic check/ }).click();
  await checkPanel();
  await button("Close link details").click();
  await button("Canvas").click();
  await expect(page.getByLabel(`Label for ${to}`)).toBeInViewport({ ratio: 1 });
  await secondPath.press("Space");
  await checkPanel();
  const panel = await details.boundingBox();
  const caption = await secondPath.getByText("Manual check").boundingBox();
  expect(panel!.y + panel!.height).toBeLessThan(caption!.y);
  await button("Remove link").click();
  await expect(secondPath).toHaveCount(0);
  await expect(button(`${from} → ${to} · Automatic check`)).toHaveCount(1);
  await button("Undo last edit").click();
  await expect(secondPath).toHaveCount(1);
  await button("Save draft").click();
  await expect(page.getByText("Saved draft", { exact: true })).toBeVisible();
});

test("Arrange boxes keeps the correction loop and row handoff clear of steps", async ({ workspace: w, signIn }) => {
  const map = importMapMarkdown(
    "# Employee start\n- Offer accepted\n- Collect employee details\n- Documents complete?\n- Request missing information\n- Prepare equipment\n- Prepare payroll\n- Ready to start",
    "start.md",
  );
  map.steps[2].kind = "decision";
  map.connections = [
    { from: "step_1", to: "step_2", label: "" },
    { from: "step_2", to: "step_3", label: "" },
    { from: "step_3", to: "step_5", label: "Yes" },
    { from: "step_3", to: "step_4", label: "Missing documentation" },
    { from: "step_4", to: "step_2", label: "Resubmit details" },
    { from: "step_5", to: "step_6", label: "" },
    { from: "step_6", to: "step_7", label: "" },
  ];
  const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, map);
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/modules/${w.people.id}/maps/${saved.id}`);
  await page.getByRole("button", { name: "Arrange boxes" }).click();
  const canvas = page.getByRole("region", { name: "Process whiteboard" });
  await expect(canvas.locator(".react-flow__edge-path")).toHaveCount(map.connections.length);
  await expect(page.getByLabel("Jump to step").locator("option").nth(4)).toHaveText("4. Prepare equipment");
  await expect(canvas.locator(".react-flow__node[data-id=step_5] b")).toHaveText("4");
  // Chromium rounds the intersection ratio of a fully visible, scaled SVG label.
  await expect(canvas.getByText("Resubmit details", { exact: true })).toBeInViewport({ ratio: 0.9999 });
  await expect.poll(() => canvas.evaluate((board) => {
    const cards = [...board.querySelectorAll(".process-board-box")].map((card) => card.getBoundingClientRect());
    return [...board.querySelectorAll<SVGPathElement>(".react-flow__edge-path")].filter((path) => {
      const matrix = path.getScreenCTM()!;
      for (let offset = 0; offset < path.getTotalLength(); offset += 5) {
        const { x, y } = path.getPointAtLength(offset).matrixTransform(matrix);
        if (cards.some((rect) => x > rect.left + 1 && x < rect.right - 1 && y > rect.top + 1 && y < rect.bottom - 1)) return true;
      }
      return false;
    }).map((path) => path.parentElement!.getAttribute("aria-label"));
  })).toEqual([]);
  await page.getByRole("button", { name: "Undo last edit" }).click();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
});

// Enable the chat UI for a page load only. Playwright intercepts the
// suggestion requests and the isolated server never receives a live key.
async function withChatFixture(owner: Parameters<typeof saveAiApiKey>[0], open: () => Promise<void>) {
  saveAiApiKey(owner, "browser-fixture-only-no-provider");
  try { await open(); }
  finally { db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run(); }
}

test("map chat uses the latest preview, keeps failed messages and applies only on request", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const chat = page.getByRole("region", { name: "Map chat" });
  const composer = chat.getByRole("textbox", { name: "Message about this map" });
  const question = "Who reviews the visitor ID?";
  const brief = "Map visitor entry from arrival to badge collection.";
  const initial = importMapMarkdown("# Visitor entry\n- Visitor arrives\n- Check visitor ID\n- Issue pass", "visitor.md");
  initial.questions = [question];
  const revised = structuredClone(initial);
  revised.steps[1].owner = "Security";
  revised.questions = [];
  const first = { reply: "The visitor receives a pass after the ID check.", map: initial,
    discovery: { references: [{ name: "Visitor handoff", version: 3 }], observations: [], gaps: [] } };
  const second = { reply: "Security now owns the ID check in the preview.", map: revised };
  const third = { reply: "Security checks the visitor ID.", map: null };
  const messages: string[] = [];
  await page.route("**/api/department-map/*/suggest", async (route) => {
    messages.push(route.request().postData()!);
    if (messages.length === 2) return route.fulfill({ status: 502, json: { error: "Please retry your message." } });
    return route.fulfill({ json: messages.length === 1 ? first : messages.length === 3 ? second : third });
  });

  await withChatFixture(w.owner, async () => {
    await page.getByRole("link", { name: "Processes", exact: true }).click();
    await expect(button("Draft process")).toBeVisible();
  });
  await page.getByLabel("Process scope").selectOption(w.people.id);
  await page.getByLabel("Describe a process").fill(brief);
  await button("Draft process").click();
  await expect(chat.getByText(brief)).toBeVisible();
  await expect(chat.getByText(first.reply)).toBeVisible();
  await chat.getByText("Approved maps checked").click();
  await expect(chat.getByText(/Visitor handoff v3/)).toBeVisible();
  await button("Reply to " + question).click();
  await expect(composer).toBeFocused();
  await composer.fill("Security");
  await composer.press("Enter");
  await expect(chat.getByRole("alert")).toHaveText("Please retry your message.");
  await expect(composer).toHaveValue("Security");
  await expect(button("Apply to draft")).toBeEnabled();
  await button("Send map message").click();
  await expect(chat.getByText(second.reply)).toBeVisible();
  const request = JSON.parse(messages[2]);
  expect(request.description).toBe("Security");
  expect(request.conversation).toEqual({ question, proposal: initial, history: [{ message: brief, reply: first.reply }] });
  await expect(page.getByRole("region", { name: "Proposed process" }).getByText("Security")).toBeVisible();
  await expect(button("Reply to " + question)).toHaveCount(0);
  await button("Zoom in").click();
  const zoom = await button("Reset to 100%").innerText();
  await composer.fill("Who checks it?");
  await composer.press("Enter");
  await expect(chat.getByText(third.reply)).toBeVisible();
  expect(JSON.parse(messages[3]).conversation.proposal).toEqual(revised);
  await expect(button("Reset to 100%")).toHaveText(zoom);
  await composer.fill("Keep this thought");
  await button("Close map chat").click();
  await expect(page.getByLabel("Process name", { exact: true })).toHaveValue("New process");
  await button("View proposal").click();
  await expect(composer).toHaveValue("Keep this thought");
  await composer.clear();
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(composer).toBeInViewport();
  await button("Map").click();
  await expect(page.getByRole("region", { name: "Proposed process" })).toBeVisible();
  await button("Chat").click();
  await expect(chat.getByText(third.reply)).toBeInViewport();
  expect(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth)).toBe(true);
  await button("Apply to draft").click();
  await expect(button("Save draft")).toBeEnabled();
  await button("Undo last edit").click();
  await expect(button("Save draft")).toBeDisabled();
  await button("Redo last edit").click();
  await button("Save draft").click();
  await expect(page.getByText("Saved draft", { exact: true })).toBeVisible();
  await expect(page.getByText("action · Security", { exact: true })).toBeVisible();
  expect(messages).toHaveLength(4);
});

test("map chat replies from Review and compares edits without replacing a changed draft", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  const initial = importMapMarkdown("# Onboarding\n- Offer accepted\n- Check documents\n- Ready to start", "example.md");
  initial.questions = ["Who checks the documents?"];
  const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, initial);
  const revised = structuredClone(initial);
  revised.steps[1].owner = "HR";
  revised.questions = [];
  const suggestions = [{ title: "Clarify responsibility", detail: "Identify who checks the documents." },
    { title: "Name the outcome", detail: "Make readiness for day one explicit." }];
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const composer = page.getByLabel("Message about this map");
  let calls = 0;
  await page.route("**/api/department-map/*/suggest", async (route) => {
    const input = route.request().postDataJSON();
    expect(input.mapId).toBe(saved.id);
    expect(input.revision).toBe(1);
    if (!calls++) {
      expect(input.description).toBe("HR");
      expect(input.conversation.question).toBe(initial.questions[0]);
      return route.fulfill({ json: { reply: "HR now checks the documents in the preview.", map: revised } });
    }
    if (calls === 2) {
      expect(input.conversation).toEqual({ history: [] });
      return route.fulfill({ json: { reply: "The document check needs an owner.", suggestions, map: initial } });
    }
    expect(input.description).toBe("Preview suggestion 2 only.");
    expect(input.conversation.history[0].suggestions).toEqual(suggestions);
    return route.fulfill({ json: { reply: "The outcome now specifies day one.", map: { ...initial, name: "Day one onboarding" } } });
  });
  await withChatFixture(w.owner, async () => {
    await page.goto(`/modules/${w.people.id}/maps/${saved.id}`);
    await expect(button("Improve with AI")).toBeVisible();
  });
  await page.getByRole("button", { name: /^Review/ }).click();
  await button("Reply in chat").click();
  await expect(button("Cancel reply")).toBeVisible();
  await composer.fill("HR");
  await composer.press("Enter");
  await expect(button("Apply to draft")).toBeEnabled();
  await button("Current draft").click();
  await expect(page.getByRole("region", { name: "Current draft" }).getByText("HR")).toHaveCount(0);
  await button("Preview").click();
  await expect(page.getByRole("region", { name: "Proposed process" }).getByText("HR")).toBeVisible();
  await page.getByText("Review changes", { exact: false }).click();
  await expect(page.getByText("Owner or team", { exact: true })).toBeVisible();
  await button("Close map chat").click();
  const name = page.getByLabel("Process name", { exact: true });
  await name.fill("Updated manually");
  await button("View proposal").click();
  await expect(button("Apply to draft")).toBeDisabled();
  await expect(page.getByRole("region", { name: "Map chat" }).getByRole("alert")).toContainText("This draft changed");
  await button("Dismiss proposal").click();
  await expect(name).toHaveValue("Updated manually");
  await button("Undo last edit").click();
  await composer.fill("Any advice?");
  await composer.press("Enter");
  await expect(page.getByText("The document check needs an owner.")).toBeVisible();
  await expect(button("Apply to draft")).toHaveCount(0);
  await expect(button("Dismiss proposal")).toHaveCount(0);
  await expect(button("Save draft")).toBeDisabled();
  await button("Use suggestion 2 in reply").click();
  await expect(composer).toHaveValue("Preview suggestion 2 only.");
  await button("Send map message").click();
  await expect(page.getByText("The outcome now specifies day one.")).toBeVisible();
  await expect(button("Apply to draft")).toBeEnabled();
});

test("enhance a process starts one saved-map preview from table chat and keeps failures editable", async ({ workspace: w, signIn }) => {
  const map = importMapMarkdown("# New Hire\n- Offer signed\n- Prepare desk\n- First day", "hire.md");
  const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, map);
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  const description = "enhance the new hire process";
  const proposed = structuredClone(map);
  proposed.steps[1].label = "Prepare desk and badge";
  const requests: unknown[] = [];
  await page.route("**/api/department-map/*/suggest", async (route) => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.fulfill({ json: { map: proposed, reply: "Added badge preparation." } });
    return route.fulfill({ status: 502, json: { error: "Please retry your message." } });
  });
  await page.evaluate((id) => sessionStorage.setItem(`workshape-ai-sidebar:${id}:v2`, JSON.stringify({
    open: true, table: { model: "journals", title: "Journal headers" },
    messages: [{ role: "user", content: "sum total" }, { role: "assistant", content: "Check the table." }],
  })), w.worker.id);
  await withChatFixture(w.owner, async () => {
    await page.goto("/work");
    await expect(page.getByText("Journal headers", { exact: true })).toBeVisible();
    const composer = page.getByLabel("Message Daywide", { exact: true });
    await composer.fill(description);
    await composer.press("Enter");
    const chat = page.getByRole("region", { name: "Map chat" });
    await expect(chat.getByText("Added badge preparation.")).toBeVisible();
    await expect(page.locator("#ai-sidebar")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Ask Daywide" })).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe(`/modules/${w.people.id}/maps/${saved.id}`);
    expect(page.url()).not.toContain("hire");
    expect(requests).toEqual([{ mapId: saved.id, revision: 1, description, conversation: { history: [] } }]);
    await expect(page.getByRole("button", { name: "Apply to draft" })).toBeEnabled();
    await chat.getByRole("button", { name: "Dismiss proposal" }).click();
    await page.reload();
    await expect(page.getByLabel("Label for Prepare desk")).toBeVisible();
    await expect(chat).toHaveCount(0);
    expect(requests).toHaveLength(1);
    await page.goto("/maps");
    await page.getByLabel("Describe a process").fill(description);
    await page.getByRole("button", { name: "Improve process" }).click();
    await expect(chat.getByRole("alert")).toHaveText("Please retry your message.");
    await expect(chat.getByLabel("Message about this map")).toHaveValue(description);
    expect(requests).toHaveLength(2);
    const outsider = await signIn(w.outsider);
    const denial = await outsider.request.post("/api/home-chat", { data: { currentMapId: saved.id,
      messages: [{ role: "user", content: description }] } });
    expect(await denial.json()).toMatchObject({ source: "workspace", createMap: null });
  });
});

test("Home starts a revision after department selection and a second request protects unsaved edits", async ({ workspace: w, signIn }) => {
  const map = importMapMarkdown("# Badge return\n- Visit reception\n- Check badge\n- Close request", "badge.md");
  const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, map);
  saveDepartmentMap(w.worker, w.ops.id, null, 0, map);
  const page = await signIn(w.worker);
  const composer = page.getByLabel("Message Daywide", { exact: true });
  let requests = 0;
  await page.route("**/api/department-map/*/suggest", async (route) => {
    requests++;
    const proposed = structuredClone(map);
    proposed.steps[1].label = "Verify badge number";
    await route.fulfill({ json: { map: proposed, reply: "Clarified the check." } });
  });
  await withChatFixture(w.owner, async () => {
    await page.goto("/");
    await composer.fill("Please improve the badge return workflow.");
    await composer.press("Enter");
    await page.getByRole("button", { name: w.people.name, exact: true }).click();
    await page.getByRole("button", { name: "Apply to draft" }).click();
    expect(new URL(page.url()).pathname).toBe(`/modules/${w.people.id}/maps/${saved.id}`);
    await expect(page.getByText("Unsaved draft", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Improve with AI" }).click();
    const message = page.getByLabel("Message about this map");
    await message.fill("Enhance this process");
    await message.press("Enter");
    await expect(page.getByText("Save the draft to chat about your latest edits.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Send map message" })).toBeDisabled();
    await expect(message).toHaveValue("Enhance this process");
    expect(requests).toBe(1);
    await expect(page.getByText("Unsaved draft", { exact: true })).toBeVisible();
  });
});

test("a single start offers a linked next step and one process assistant", async ({ workspace: w, signIn }) => {
  const map = importMapMarkdown("# New hire\n- Offer accepted", "hire.md");
  saveDepartmentMap(w.worker, w.people.id, null, 0, map);
  const page = await signIn(w.worker);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await withChatFixture(w.owner, async () => {
    await page.goto("/maps");
    await expect(button("Ask Daywide")).toHaveCount(0);
    await page.getByRole("link", { name: "New hire", exact: true }).click();
    await expect(button("Improve with AI")).toBeVisible();
  });
  await expect(page.getByRole("region", { name: "Process files" })).toHaveCount(0);
  await expect(page.getByText("Recent chats")).toHaveCount(0);
  await expect(button("Add next step")).toHaveCSS("opacity", "1");
  await button("Add next step").press("Enter");
  await button("Action").press("Enter");
  await expect(page.getByLabel("Label for New action")).toBeFocused();
  await expect(button("Offer accepted → New action")).toHaveCount(1);
  await button("Undo last edit").click();
  await button("Improve with AI").click();
  await button("Complete process").click();
  await expect(page.getByLabel("Message about this map")).toHaveValue("Complete this process from start to finish.");
  await button("Close map chat").click();
  await expect(button("Improve with AI")).toBeFocused();
  await page.setViewportSize({ width: 320, height: 720 });
  await expect(button("Text view")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Add next step")).toBeInViewport();
  await button("Improve with AI").click();
  await expect(page.getByLabel("Message about this map")).toHaveValue("Complete this process from start to finish.");
  const complete = importMapMarkdown("# New hire\n- Hiring need identified\n- Select candidate\n- Complete onboarding\n- Ready for work", "hire.md");
  complete.steps[1].sourceIds = ["tool:recruitment"];
  complete.steps[2].sourceIds = ["tool:employee-lifecycle"];
  await page.route("**/api/department-map/*/suggest", async (route) => {
    expect(route.request().postDataJSON().description).toBe("complete new hire process");
    await route.fulfill({ json: { map: complete, reply: "Included hiring through onboarding." } });
  });
  await page.getByLabel("Message about this map").fill("complete new hire process");
  await button("Send map message").click();
  await expect(page.getByText("Linked in this preview").locator("..")).toContainText("Recruitment");
  await expect(page.getByText("Linked in this preview").locator("..")).toContainText("Onboarding and offboarding");
  await expect(button("Apply to draft")).toBeEnabled();
  await button("Map").click();
  await expect(page.getByRole("region", { name: "Proposed process" }).getByText("Select candidate", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(320);
});

test("Processes keeps workspace chat drafts on Home", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 1440, height: 900 });
  const message = page.getByLabel("Message Daywide", { exact: true });
  const draft = "Keep this workspace draft";
  await withChatFixture(w.owner, async () => {
    await page.goto("/");
    await message.fill(draft);
    await page.getByRole("link", { name: "Processes", exact: true }).click();
    await expect(page.locator("#ai-sidebar")).toHaveCount(0);
    await page.getByRole("link", { name: "New chat", exact: true }).click();
    await expect(message).toHaveValue("");
    await page.getByRole("link", { name: "Processes", exact: true }).click();
    await page.getByRole("link", { name: draft, exact: true }).click();
    await expect(page).toHaveURL("/");
    await expect(message).toHaveValue(draft);
  });
});

test("Find resources shows gaps even without matches and keeps new links in review until applied", async ({ workspace: w, signIn }) => {
  const map = importMapMarkdown("# Hiring\n- Vacancy approved\n- Interview applicants\n- Register laptops\n- Ready to begin", "hire.md");
  const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, map);
  const page = await signIn(w.worker);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await withChatFixture(w.owner, async () => {
    await page.goto(`/modules/${w.people.id}/maps/${saved.id}`);
    await button("Improve with AI").click();
  });
  const linked = structuredClone(map);
  linked.steps[1].sourceIds = ["tool:recruitment"];
  let requests = 0;
  const discovery = { references: [{ name: "Selection", version: 2 }], observations: [],
    gaps: [{ stepId: map.steps[2].id, need: "Check for an asset register" }] };
  await page.route("**/api/department-map/*/suggest", async (route) => {
    const input = route.request().postDataJSON();
    expect(input.description).toMatch(/^Find and link resources/);
    expect(JSON.stringify(input)).not.toContain("Selection");
    requests++;
    await route.fulfill({ json: { map: requests === 1 ? null : linked, discovery,
      reply: requests === 1 ? "No new links." : "One new link." } });
  });
  await button("Find resources").press("Enter");
  const message = page.getByLabel("Message about this map");
  const prompt = await message.inputValue();
  await message.press("Enter");
  const review = page.getByRole("region", { name: "Resource review" });
  await expect(review.getByText(/Check for an asset register/)).toBeVisible();
  await expect(button("Apply to draft")).toHaveCount(0);
  const picker = review.getByLabel("Link a resource for Register laptops");
  await picker.selectOption("tool:employee-lifecycle");
  await expect(button("Apply to draft")).toBeEnabled();
  await expect(review.getByText("Selected resources")).toBeVisible();
  await button("Dismiss proposal").click();
  await expect(review).toHaveCount(0);
  expect(requests).toBe(1);
  await message.fill(prompt);
  await button("Send map message").click();
  await review.getByText("Linked in this preview").click();
  await expect(review.getByText(/Interview applicants/)).toBeVisible();
  await expect(review.getByText("Recruitment · Tool · Reference only · New link")).toBeVisible();
  await expect(review.getByRole("link", { name: "Recruitment" })).toHaveCount(0);
  await expect(review.getByText(/Selection v2/)).toBeVisible();
  const include = review.getByRole("checkbox", { name: "Include Recruitment for Interview applicants" });
  await button("Current draft").click();
  await include.press("Space");
  await expect(button("Preview")).toHaveAttribute("aria-pressed", "true");
  await expect(button("Apply to draft")).toBeDisabled();
  await expect(review.getByText("Choose links")).toBeVisible();
  await expect(page.getByText("No changes selected")).toBeVisible();
  await include.press("Space");
  await expect(button("Apply to draft")).toBeEnabled();
  const draft = () => readDepartmentMap(w.worker, w.people.id, saved.id).map;
  expect(draft()).toEqual(map);
  await button("Apply to draft").click();
  expect(draft()).toEqual(map);
  await button("Undo last edit").click();
  await expect(button("Save draft")).toBeDisabled();
  await button("Redo last edit").click();
  await button("Save draft").click();
  await expect.poll(draft).toEqual(linked);
});

test("link choices stay with the preview across mobile, a failed follow-up, undo and save", async ({ workspace: w, signIn }) => {
  const form = saveDefinition(w.owner, { id: null, revision: 0, ownerId: w.owner.id, hrReviewerId: "", questions: [],
    draft: { name: "Equipment request", purpose: "Prepare a workstation.", escalation: null,
      fields: [{ key: "kit", label: "Equipment", type: "text", required: true, options: [] }] } }, true, w.people.id);
  const formId = `app:${form.id}:v1`;
  const original = importMapMarkdown("# New hire\n- Offer signed\n- Enter employee details\n- Prepare laptop\n- Ready to start", "hire.md");
  original.steps[1].sourceIds = ["object:employees"];
  const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, original);
  const proposed = structuredClone(original);
  proposed.steps[1].sourceIds.push("tool:employee-lifecycle");
  proposed.steps[2].sourceIds.push("tool:employee-lifecycle");
  const edited = structuredClone(proposed);
  edited.steps[2].sourceIds = [formId];
  const page = await signIn(w.worker);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 1440, height: 900 });
  await withChatFixture(w.owner, async () => {
    await page.goto(`/modules/${w.people.id}/maps/${saved.id}`);
    await button("Improve with AI").click();
  });
  let requests = 0;
  await page.route("**/api/department-map/*/suggest", async (route) => {
    if (++requests === 1) return route.fulfill({ json: { map: proposed, reply: "I found links for two steps.",
      discovery: { references: [], observations: [], gaps: [{ stepId: original.steps[2].id, need: "Confirm how to request equipment" }] } } });
    expect(route.request().postDataJSON().conversation.proposal).toEqual(edited);
    await route.fulfill({ status: 502, json: { error: "Try again later." } });
  });
  await button("Find resources").click();
  await button("Send map message").click();
  const review = page.getByRole("region", { name: "Resource review" });
  await review.getByText("Linked in this preview").click();
  await expect(review.getByRole("checkbox")).toHaveCount(2);
  const choice = review.getByRole("checkbox", { name: "Include Onboarding and offboarding for Prepare laptop" });
  await choice.uncheck();
  const picker = review.getByLabel("Link a resource for Prepare laptop");
  await picker.selectOption(formId);
  await expect(review.getByRole("link", { name: "Equipment request" })).toHaveAttribute("href", `/processes/${form.id}/request`);
  const preview = page.getByRole("region", { name: "Proposed process" });
  await expect(preview.getByText("Equipment request", { exact: true })).toBeVisible();
  await button("Close map chat").click();
  await page.setViewportSize({ width: 320, height: 720 });
  await button("View proposal").click();
  await expect(picker).toHaveValue(formId);
  await button("Map").click();
  await expect(preview.getByText("Equipment request", { exact: true })).toBeVisible();
  await button("Chat").click();
  await review.getByText("Linked in this preview").click();
  await expect(choice).not.toBeChecked();
  await expect(review.getByRole("checkbox", { name: /Enter employee details/ })).toBeChecked();
  await choice.scrollIntoViewIfNeeded();
  expect(await review.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  const message = page.getByLabel("Message about this map");
  await message.fill("Who prepares the laptop?");
  await message.press("Enter");
  await expect(page.getByRole("region", { name: "Map chat" }).getByRole("alert")).toHaveText("Try again later.");
  await expect(picker).toHaveValue(formId);
  await message.clear();
  await button("Apply to draft").click();
  await button("Undo last edit").click();
  await expect(button("Save draft")).toBeDisabled();
  await button("Redo last edit").click();
  await button("Save draft").click();
  await expect.poll(() => readDepartmentMap(w.worker, w.people.id, saved.id).map).toEqual(edited);
  expect(requests).toBe(2);
});

test("Processes shows recent maps and distinguishes questions from completing a saved map on mobile", async ({ workspace: w, signIn }) => {
  const map = importMapMarkdown("# New hire\n- Offer accepted\n- Welcome", "hire.md");
  const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, map);
  const page = await signIn(w.worker);
  await page.setViewportSize({ width: 375, height: 812 });
  await withChatFixture(w.owner, async () => {
    await page.goto("/maps");
    const recent = page.getByRole("region", { name: "Continue working" });
    await expect(recent.getByRole("link", { name: /New hire/ })).toHaveAttribute("href", `/modules/${w.people.id}/maps/${saved.id}`);
    await recent.getByRole("button", { name: "Browse processes" }).click();
    await expect(page.getByLabel("Search maps")).toBeFocused();
    await page.keyboard.press("Escape");
    const box = page.getByLabel("Describe a process");
    await box.fill("Can you show me the new hire process?");
    await expect(page.getByRole("button", { name: "Open map" })).toBeVisible();
    await box.fill("Who owns onboarding");
    await expect(page.getByRole("button", { name: "Ask maps" })).toBeVisible();
    await box.fill("Complete new hire process");
    await expect(page.getByText(/Preview changes to/)).toContainText(w.people.name);
    await expect(page.getByRole("button", { name: "Improve process" })).toBeEnabled();
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(375);
    await page.getByRole("button", { name: "Create a new process" }).click();
    await expect(page.getByRole("button", { name: "Draft process" })).toBeEnabled();
    await expect(box).toHaveValue("Complete new hire process");
  });
});

test("Home resolves live tools, work and approval routing with role-specific GL setup", async ({ workspace: w, signIn }) => {
  await withChatFixture(w.owner, async () => {
    const page = await signIn(w.worker);
    const admin = await signIn(w.finance);
    const outsider = await signIn(w.outsider);
    const ask = async (user: typeof page, content: string) => {
      const response = await user.request.post("/api/home-chat", { data: { messages: [{ role: "user", content }] } });
      expect(response.ok()).toBeTruthy();
      const result = await response.json();
      expect(result.source).toBe("workspace");
      return result;
    };
    const box = page.getByLabel("Message Daywide", { exact: true });
    await box.fill("how can I view a GL report");
    await box.press("Enter");
    await page.getByRole("link", { name: /General ledger balances/ }).click();
    await expect(page.getByRole("heading", { name: "General ledger balances" })).toBeVisible();
    expect((await ask(page, "What needs my attention?")).showWorkQueue).toBe(true);
    expect((await ask(page, "Who approves purchases?")).answer).toContain("department admins");
    expect((await ask(page, "Open Budget planner")).destinations[0].href).toBe(`/finance/${w.money.id}?view=budgets`);
    const map = importMapMarkdown("# Tenant entry\n- Arrive\n- Register", "visit.md");
    const saved = saveDepartmentMap(w.worker, w.people.id, null, 0, map);
    expect((await ask(page, "Open the tenant entry process")).destinations[0].href).toBe(`/modules/${w.people.id}/maps/${saved.id}`);
    expect((await ask(outsider, "Open the tenant entry process")).destinations).toEqual([{ name: "Browse processes", href: "/maps" }]);
    const denied = await ask(outsider, "Show me the GL");
    expect(denied.destinations).toEqual([{ name: "Browse tools", href: "/tools" }]);
    db().prepare("DELETE FROM module_tools WHERE domain_id = ? AND tool_id = 'finance-reports'").run(w.money.id);
    expect((await ask(page, "Show me the GL")).destinations[0].href).toContain("view=actuals&postings=1");
    expect((await ask(admin, "Show me the GL")).destinations[0].href).toContain("settings?tab=tools#tool-finance-suite");
  });
});
