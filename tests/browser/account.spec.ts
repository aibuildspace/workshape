import { test, expect } from "./fixtures";

test("production sign-in and the account menu omit development impersonation", async ({ workspace: w, signIn, page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in to Workshape", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Test profile", exact: true })).toHaveCount(0);
  const member = await signIn(w.worker);
  await member.getByRole("button", { name: "Account options", exact: true }).click();
  const menu = member.getByRole("region", { name: "Account options", exact: true });
  await expect(menu.getByText(w.worker.name, { exact: true })).toBeVisible();
  await expect(menu.getByText("Employee", { exact: true })).toBeVisible();
  await expect(menu.getByRole("combobox")).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Administration", exact: true })).toHaveCount(0);
  await member.getByRole("button", { name: "Account options", exact: true }).press("Escape");
  await expect(menu).not.toBeVisible();
});
