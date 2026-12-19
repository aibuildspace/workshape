import { test, expect, openTool } from "./fixtures";
import { saveAiApiKey } from "../../src/lib/ai-provider";
import { createAgent, saveAgent, saveSource } from "../../src/lib/agents";
import { db } from "../../src/lib/db";
import { setDepartmentTool } from "../../src/lib/module-setup";
import { addDocumentVersion, reviewDocumentVersion } from "../../src/lib/team-tools";

test("Skills filters, recovers a failed draft and keeps manual edits across worksheets", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.worker);
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const invoice = "Invoice 42 at AUD 18.", order = "Order 42 at AUD 15.";
  const requests: unknown[] = [];
  await page.route("**/api/skills", async (route) => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 1) return route.fulfill({ status: 502, json: { error: "Retry this draft." } });
    return route.fulfill({ json: { sections: [
      { text: "Reference 42", evidence: [{ source: "A", quote: invoice }] },
      { text: "Unit prices differ", evidence: [{ source: "A", quote: invoice }, { source: "B", quote: order }] },
      { text: "", evidence: [] },
    ] } });
  });
  saveAiApiKey(w.owner, "browser-fixture-only-no-provider");
  try {
    await page.goto("/tools");
    await page.getByRole("link", { name: "Skills", exact: true }).click();
    await expect(page.getByText("33 skills", { exact: true })).toBeVisible();
  } finally { db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run(); }
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: "Search skills" })).toBeFocused();
  await page.getByLabel("Filter skills").selectOption("Finance");
  await expect(page.getByText("2 skills", { exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search skills" }).fill("invoice");
  await expect(page.getByText("1 skill", { exact: true })).toBeVisible();
  const match = button("Reconcile an invoice");
  await match.press("Enter");
  await expect(page.getByRole("heading", { name: "Reconcile an invoice" })).toBeFocused();
  await field("Invoice").fill(invoice);
  await expect(button("Suggest with AI")).toBeDisabled();
  await field("Purchase order").fill(order);
  await field("Matched lines").fill("Keep my finding");
  await button("Suggest with AI").click();
  await expect(page.getByText("Retry this draft.")).toBeVisible();
  await expect(field("Invoice")).toHaveValue(invoice);
  await expect(field("Purchase order")).toHaveValue(order);
  await expect(field("Matched lines")).toHaveValue("Keep my finding");
  await button("Suggest with AI").click();
  await page.getByText("Source quotes · 2").click();
  await expect(page.locator("blockquote").filter({ hasText: order })).toBeVisible();
  expect(requests[1]).toEqual({ skillId: "invoice-match", version: 1, source: { kind: "paste", text: invoice }, comparison: order });
  await expect(field("Discrepancies")).toHaveValue("");
  await button("Fill empty sections").click();
  await expect(field("Matched lines")).toHaveValue("Keep my finding");
  await expect(field("Discrepancies")).toHaveValue("Unit prices differ");
  await expect(button("Copy draft")).toBeEnabled();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await button("Back to skills").click();
  await expect(match).toBeFocused();
  await button("Clear filters").click();
  await button("Summarise a document").click();
  await expect(field("Main point")).toHaveValue("");
  await button("Back to skills").click();
  await match.click();
  await expect(field("Matched lines")).toHaveValue("Keep my finding");
  await button("Replace this section").click();
  await expect(field("Matched lines")).toHaveValue("Reference 42");
  await field("Invoice").fill("A different invoice");
  await expect(page.getByText(/Source updated. Check your draft/)).toBeVisible();
  await expect(page.getByText("Source quotes · 2")).toHaveCount(0);
  await expect(field("Discrepancies")).toHaveValue("Unit prices differ");
});

test("an administrator saves an approved file's worksheet privately and publishes it separately", async ({ workspace: w, signIn }) => {
  setDepartmentTool(w.hr, { domainId: w.ops.id, templateId: "knowledge-base", installed: true });
  const text = "Book a training room. Issue the laptop and record its tag.";
  const { id } = addDocumentVersion(w.worker, w.ops.id, { documentId: null, expectedVersion: null, title: "Equipment pickup",
    filename: "kit.txt", mediaType: "text/plain", text, bytes: Buffer.from(text) });
  reviewDocumentVersion(w.hr, w.ops.id, { documentId: id, version: 1, decision: "approved", note: "" });
  const admin = await signIn(w.hr), member = await signIn(w.worker);
  await admin.setViewportSize({ width: 390, height: 844 });
  for (const page of [member, admin]) {
    await openTool(page, "Document review", w.ops.name);
    await page.getByRole("link", { name: "Equipment pickup", exact: true }).click();
    await page.getByText("Use a skill on this source").click();
    await page.getByRole("button", { name: "Draft a procedure" }).click();
  }
  await expect(member.getByText("Save to Knowledge base")).toHaveCount(0);
  await admin.getByText("Save to Knowledge base").press("Enter");
  const save = admin.getByRole("button", { name: "Save article draft" });
  await expect(save).toBeDisabled();
  await admin.getByRole("textbox", { name: "Steps", exact: true }).fill("Log the equipment tag.");
  await expect(admin.getByLabel("Article title")).toHaveValue("Equipment pickup");
  await admin.getByLabel("Article title").fill("Pickup instructions");
  await save.click();
  const open = admin.getByRole("link", { name: "Open draft in Knowledge base" });
  await expect(open).toBeVisible();
  expect(await admin.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await open.click();
  await expect(admin.getByRole("heading", { name: "Pickup instructions" })).toBeVisible();
  await admin.reload();
  const article = admin.locator("article").filter({ hasText: "Pickup instructions" });
  await expect(article).toContainText("Log the equipment tag.");
  await expect(article).not.toContainText("Book a training room.");
  const source = article.getByRole("link", { name: "kit.txt · v1" });
  await expect(source).toHaveAttribute("href", new RegExp("document=" + id));
  await openTool(member, "Knowledge base", w.ops.name);
  await expect(member.getByText("No articles have been published yet.")).toBeVisible();
  await article.getByText("Publish article", { exact: true }).click();
  await article.getByRole("button", { name: "Confirm publication" }).click();
  await expect(article.getByText("Version 1", { exact: true })).toBeVisible();
  await member.reload();
  await expect(member.getByText(/Log the equipment tag/)).toBeVisible();
  await expect(member.getByText(/kit\.txt/)).toHaveCount(0);
  await source.click();
  await expect(admin.locator("#document-details")).toContainText(text);
});

test("document and contract skills remain usable manually and API checks identity, origin and source access", async ({
  workspace: w, signIn, request, baseURL,
}) => {
  const page = await signIn(w.worker);
  const title = "Depot guide";
  const file = (text: string) => ({ filename: "depot.txt", mediaType: "text/plain", text, bytes: Buffer.from(text) });
  const { id: documentId } = addDocumentVersion(w.worker, w.ops.id, { documentId: null, expectedVersion: null,
    title, ...file("The old fictional site opens in April.") });
  reviewDocumentVersion(w.hr, w.ops.id, { documentId, version: 1, decision: "approved", note: "" });
  addDocumentVersion(w.worker, w.ops.id, { documentId, expectedVersion: 1, title, ...file("The new site opens in May.") });
  const data = { skillId: "summarise", version: 1, source: { kind: "document", domainId: w.ops.id,
    toolId: "document-review", documentId, version: 2 } };
  const headers = { Origin: baseURL! };
  expect((await request.post("/api/skills", { data, headers })).status()).toBe(401);
  expect((await page.request.post("/api/skills", { data, headers: { Origin: "https://wrong.invalid" } })).status()).toBe(403);
  expect((await page.request.post("/api/skills", { data: { ...data, role: "function_owner" }, headers })).status()).toBe(400);
  const outsider = await signIn(w.outsider);
  expect((await outsider.request.post("/api/skills", { data, headers })).status()).toBe(404);
  for (const tool of ["Document review", "Document registry"]) {
    await openTool(page, tool, w.ops.name);
    await page.getByRole("link", { name: title, exact: true }).click();
    await page.getByText("Use a skill on this source").click();
    await page.getByRole("button", { name: "Compare versions" }).click();
    await expect(page.getByText(/depot.txt · v2 and v1/)).toBeVisible();
    await expect(page.getByText(/AI is unavailable. Use the prompts/)).toBeVisible();
    await page.getByRole("button", { name: "Back to skills" }).click();
    await page.getByRole("button", { name: "Summarise a document" }).click();
    await page.getByRole("textbox", { name: "Main point" }).fill("Opens in May.");
    await expect(page.getByRole("button", { name: "Copy draft" })).toBeEnabled();
  }

  const setup = { templateId: "contract-obligations", domainId: w.ops.id, name: "Depot contracts", instructions: "" };
  const agent = createAgent(w.hr, setup);
  saveAgent(w.hr, agent.id, { expectedRevision: 1, name: setup.name, instructions: "", activate: true });
  saveSource(w.worker, agent.id, file("The fictional lease ends in May."));
  await page.goto(`/agents/${agent.id}`);
  await page.getByText("Use a skill on this source").click();
  await expect(page.locator(".skill-choice")).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Reconcile an invoice" })).toHaveCount(0);
  await page.getByRole("button", { name: "Find contract dates" }).click();
  await expect(page.getByRole("heading", { name: "Your draft" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy draft" })).toBeDisabled();
});
