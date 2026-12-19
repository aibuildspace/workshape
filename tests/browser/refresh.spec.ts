import type { Page } from "@playwright/test";
import { saveDepartmentMap } from "../../src/lib/department-process-maps";
import { importMapMarkdown } from "../../src/lib/map-markdown";
import { test, expect } from "./fixtures";

// Hold the client bundles so a passing assertion can't just be Playwright
// retrying until hydration has corrected a bad first paint.
async function checkFirstPaint(page: Page, check: () => Promise<void>) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const scripts = /\/_next\/static\/.*\.js(?:\?|$)/;
  await page.route(scripts, async (route) => { await gate; await route.continue(); });
  try {
    await page.reload({ waitUntil: "commit" });
    await expect(page.getByRole("main")).toBeVisible();
    await check();
  } finally {
    release();
    await page.waitForLoadState("load");
    await page.unroute(scripts);
  }
}

test("the header shows a labelled assistant button without hovering", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.worker);
  await page.goto("/tools");
  const ask = page.getByRole("button", { name: "Ask Daywide", exact: true });
  for (const width of [1280, 375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(ask).toBeInViewport({ ratio: 1 });
    await expect(ask).toHaveText(width === 320 ? "Ask" : "Ask Daywide", { useInnerText: true });
  }
  await ask.press("Enter");
  await expect(page.getByRole("button", { name: "Close AI chat" })).toBeVisible();
});

test("refresh keeps the saved navigation, assistant and form groups in place", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.owner);
  await page.setViewportSize({ width: 1440, height: 900 });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Expand sidebar").click();
  await page.getByRole("link", { name: "Work", exact: true }).click();
  const heading = page.getByRole("heading", { name: "Work queue" });
  await expect(heading).toBeVisible();
  await button("Ask Daywide").click();
  await expect(button("Close AI chat")).toBeVisible();
  const position = await heading.boundingBox();
  const main = await page.getByRole("main").boundingBox();
  await checkFirstPaint(page, async () => {
    await expect(button("Close AI chat")).toBeVisible();
    expect(await heading.boundingBox()).toEqual(position);
    expect(await page.getByRole("main").boundingBox()).toEqual(main);
  });
  await expect(button("Collapse sidebar")).toBeVisible();
  await button("Close AI chat").click();
  await expect(button("Ask Daywide")).toBeVisible();
  await page.goto("/processes?view=manage");
  const group = page.getByRole("button", { name: new RegExp(w.people.name) });
  const wasOpen = await group.getAttribute("aria-expanded") === "true";
  const content = page.locator(`#domain-content-${w.people.id}`);
  await group.click();
  const checkGroup = async () => {
    await expect(group).toHaveAttribute("aria-expanded", String(!wasOpen));
    await expect(content).toHaveJSProperty("hidden", wasOpen);
  };
  await checkGroup();
  await checkFirstPaint(page, checkGroup);
  await checkGroup();
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", String(wasOpen));
});

test("refresh picks the right process layout before the editor starts", async ({ workspace: w, signIn }) => {
  const map = importMapMarkdown("# Visitor badges\n1. Receive request\n2. Print badge\n3. Collect badge", "badges.md");
  const draft = saveDepartmentMap(w.worker, w.people.id, null, 0, map);
  const page = await signIn(w.worker);
  const url = `/modules/${w.people.id}/maps/${draft.id}`;
  const library = page.getByRole("complementary", { name: "Map library" });
  const files = page.getByRole("region", { name: "Process files" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(url);
  await expect(page.getByLabel("Label for Collect badge")).toBeInViewport({ ratio: 1 });
  const canvas = page.getByRole("region", { name: "Process whiteboard" });
  const position = await canvas.boundingBox();
  await checkFirstPaint(page, async () => {
    await expect(library).toBeVisible();
    await expect(files).toBeHidden();
    expect(await canvas.boundingBox()).toEqual(position);
  });
  await expect(page.getByLabel("Label for Collect badge")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 390, height: 844 });
  await checkFirstPaint(page, async () => {
    await expect(page.getByRole("heading", { name: "Process steps" })).toBeVisible();
    await expect(library).toBeHidden();
    await expect(files).toBeHidden();
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  });
  await expect(page.getByRole("button", { name: "Text view" })).toHaveAttribute("aria-pressed", "true");
  await page.goto("/maps");
  await checkFirstPaint(page, async () => {
    await expect(page.getByRole("heading", { name: /^Create (or improve )?a process$/ })).toBeVisible();
    await expect(library).toBeHidden();
    await expect(page.getByRole("button", { name: "Show map library" })).toBeVisible();
  });
  await page.goto("/process-landscape");
  await checkFirstPaint(page, async () => {
    await expect(page.getByRole("region", { name: "Processes by department" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Process map by department" })).toBeHidden();
  });
});
