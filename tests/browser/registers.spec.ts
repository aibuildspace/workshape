import { dateAfter, expect, openTool, test } from "./fixtures";
import { saveAiApiKey } from "../../src/lib/ai-provider";
import { db } from "../../src/lib/db";

test("department registers install from Templates and preserve reviewed decisions and risks", async ({ workspace: w, signIn }) => {
  const admin = await signIn(w.hr), member = await signIn(w.worker), outsider = await signIn(w.outsider);
  for (const [name, skill] of [["Decision log", "Extract decisions from notes"], ["Risk register", "Extract risks from updates"]]) {
    await admin.goto("/templates?from=library");
    await admin.getByRole("button", { name: `Review ${name}`, exact: true }).click();
    await admin.getByText("Bundle definition", { exact: false }).press("Enter");
    await expect(admin.getByText(skill, { exact: true })).toBeVisible();
    await admin.getByRole("combobox", { name: "Department", exact: true }).selectOption(w.ops.id);
    await admin.getByRole("button", { name: "Approve and add to department" }).click();
    await admin.getByRole("link", { name: `Open ${name}`, exact: true }).click();
    await expect(admin.getByRole("heading", { name, exact: true })).toBeVisible();
  }

  // Remove the temporary credential before sending notes to exercise manual recovery without a live call.
  saveAiApiKey(w.owner, "browser-fixture-only-no-provider");
  const extract = member.getByRole("button", { name: "Extract decisions from notes with AI" });
  try {
    await openTool(member, "Decision log", w.ops.name);
    await expect(extract).toBeVisible();
  }
  finally { db().prepare("DELETE FROM ai_provider_settings WHERE provider = 'openai'").run(); }
  const title = "Keep the local depot";
  await member.getByLabel("What was decided?").fill(title);
  await extract.click();
  const notes = "The group agreed to keep the local depot.";
  const notesInput = member.getByRole("textbox", { name: "Notes", exact: true });
  await notesInput.fill(notes);
  await member.getByRole("button", { name: "Suggest with AI" }).click();
  await expect(member.getByRole("alert").filter({ hasText: "AI is not configured" })).toBeVisible();
  await expect(notesInput).toHaveValue(notes);
  await member.getByRole("button", { name: "New decision" }).click();
  await expect(member.getByLabel("What was decided?")).toHaveValue(title);
  await member.getByLabel("Decision maker").fill("Operations group");
  await member.getByLabel("Rationale").fill("The local depot reduces delivery times.");
  await member.getByRole("button", { name: "Record decision" }).click();
  await expect(member.getByRole("heading", { name: title })).toBeVisible();
  await expect(member.getByText("Supersede decision")).toHaveCount(0);
  await outsider.goto(member.url());
  await expect(outsider.getByRole("heading", { name: "Page unavailable" })).toBeVisible();

  await admin.getByRole("link", { name: "Decisions", exact: true }).click();
  await admin.getByText("Supersede decision", { exact: true }).first().press("Enter");
  await admin.getByLabel("Reason for change").fill("The new warehouse opened.");
  await admin.getByRole("button", { name: "Supersede decision" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "is now superseded" })).toBeVisible();
  await member.reload();
  await member.getByRole("button", { name: "Superseded", exact: true }).click();
  await member.getByText("History · 2").press("Enter");
  await expect(member.getByText("The new warehouse opened.")).toBeVisible();

  await member.setViewportSize({ width: 390, height: 844 });
  await member.goto("/objects");
  await member.getByRole("link", { name: `Risks in ${w.ops.name}` }).click();
  await member.getByLabel("What could go wrong?").fill("Deliveries could be delayed");
  await member.getByLabel("Impact and mitigation").fill("Keep spare equipment at the depot.");
  await member.getByLabel("Risk owner").fill("Dispatch");
  await member.getByLabel("Review date").fill(dateAfter(-1));
  await member.getByRole("button", { name: "Record risk" }).click();
  await expect(member.getByRole("heading", { name: "Deliveries could be delayed" })).toBeVisible();
  await member.getByRole("button", { name: "Review overdue" }).click();
  await member.getByRole("searchbox", { name: "Search risks" }).fill("dispatch equipment");
  await expect(member.getByText("Keep spare equipment at the depot.")).toBeVisible();
  expect(await member.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  await openTool(admin, "Risk register", w.ops.name);
  await admin.getByText("Review risk", { exact: true }).click();
  await admin.getByLabel("Review note").fill("Monitoring the backup supplier.");
  await admin.getByLabel("Next review date").fill(dateAfter(-1));
  await admin.getByRole("button", { name: "Record review" }).click();
  await expect(admin.getByRole("alert").filter({ hasText: "future review date" })).toBeVisible();
  await expect(admin.getByLabel("Review note")).toHaveValue("Monitoring the backup supplier.");
  await admin.getByLabel("Next review date").fill(dateAfter(7));
  await admin.getByRole("button", { name: "Record review" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Next review for" })).toBeVisible();
  await admin.getByText("History · 2").click();
  await expect(admin.getByText("Monitoring the backup supplier.")).toBeVisible();
  await admin.getByRole("button", { name: "Review overdue" }).click();
  await expect(admin.getByText("No matches in this view.")).toBeVisible();
  await admin.getByRole("button", { name: "Open", exact: true }).click();
  await admin.getByText("Resolve risk", { exact: true }).first().click();
  await admin.getByLabel("Reason for change").fill("Backup supplier confirmed.");
  await admin.getByRole("button", { name: "Resolve risk" }).click();
  await expect(admin.getByRole("status").filter({ hasText: "is now resolved" })).toBeVisible();
  await admin.getByRole("button", { name: "Resolved", exact: true }).click();
  await expect(admin.getByText("Reopen risk").first()).toBeVisible();
});
