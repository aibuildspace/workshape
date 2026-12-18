import { test, expect } from "./fixtures";

test("copy and feedback share one row on desktop and mobile", async ({ workspace, signIn }) => {
  const page = await signIn(workspace.worker);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(id => sessionStorage.setItem(`workshape-ai-sidebar:${id}:v2`, JSON.stringify({
    context: { task: "Onboarding", change: "", employee: "", department: "" },
    messages: [
      { role: "user", content: "How do I onboard someone?" },
      { role: "assistant", content: "Open the onboarding form.", replyTraceId: crypto.randomUUID(),
        links: [{ id: crypto.randomUUID(), name: "Employee onboarding" }],
        checks: { reply: "passed", appLinks: "passed", workspaceActions: "skipped" } },
    ],
  })), workspace.worker.id);
  await page.goto("/");
  const copy = page.getByRole("button", { name: "Copy reply" });
  await expect(copy).toBeVisible();
  await expect(page.getByText("Working on", { exact: true })).toHaveCount(0);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 812 });
    const votes = page.getByRole("group", { name: "Rate reply" });
    await expect(votes).toBeVisible();
    expect((await copy.boundingBox())!.y).toBe((await votes.boundingBox())!.y);
  }
  await copy.click();
  await expect(page.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Open the onboarding form.");
});
