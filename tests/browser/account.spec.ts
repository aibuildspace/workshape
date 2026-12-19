import { test, expect } from "./fixtures";

test("production sign-in and the account menu omit development impersonation", async ({ workspace: w, signIn, page }) => {
  await page.goto("/login");
  await expect(page).toHaveTitle("Daywide");
  await expect(page.locator(".brand")).toHaveText("Daywide");
  await expect(page.getByRole("heading", { name: "Sign in to Daywide", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Test profile", exact: true })).toHaveCount(0);
  const member = await signIn(w.worker);
  await expect(member.getByRole("link", { name: "Daywide home", exact: true })).toBeVisible();
  await member.getByRole("button", { name: "Account options", exact: true }).click();
  const menu = member.getByRole("region", { name: "Account options", exact: true });
  await expect(menu.getByText(w.worker.name, { exact: true })).toBeVisible();
  await expect(menu.getByText("Employee", { exact: true })).toBeVisible();
  await expect(menu.getByRole("combobox")).toHaveCount(0);
  await expect(menu.getByRole("link", { name: "Administration", exact: true })).toHaveCount(0);
  await member.getByRole("button", { name: "Account options", exact: true }).press("Escape");
  await expect(menu).not.toBeVisible();
});

test("Administration shows the built-in model tiers", async ({ workspace: w, signIn }) => {
  const page = await signIn(w.owner);
  await page.goto("/admin");
  await page.getByText("Model routing", { exact: true }).click();
  for (const [label, model] of [["Default", "gpt-6.2-sol"], ["Fast", "gpt-6-luna"], ["Reasoning", "gpt-6.3-astra"]]) {
    await expect(page.getByLabel(label + " model", { exact: true })).toHaveAttribute("placeholder", model);
  }
});

test("a People member can see their own tasks while only authorised admins can review or change access", async ({ workspace: w, signIn }) => {
  const owner = await signIn(w.owner), admin = await signIn(w.hr), person = await signIn(w.outsider);
  const unavailable = async (page: typeof person, url: string) => {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: "Page unavailable" })).toBeVisible();
  };
  const tool = `/hr/${w.people.id}`;
  await unavailable(person, tool);
  await unavailable(admin, "/admin");
  await unavailable(admin, "/accounts");
  await unavailable(admin, `/admin/permissions?view=resources&department=${w.money.id}`);

  await owner.getByRole("button", { name: "Account options" }).click();
  await owner.getByRole("link", { name: "Administration", exact: true }).click();
  await owner.getByRole("link", { name: /Open permissions/ }).click();
  await owner.getByRole("link", { name: "Department access" }).click();
  await owner.getByRole("link", { name: `Review resource access in ${w.people.name}` }).click();
  const department = owner.getByRole("combobox", { name: "Department" });
  const personPicker = owner.getByRole("combobox", { name: "Person" });
  const manage = owner.getByRole("link", { name: /Manage members/ });
  await department.selectOption(w.money.id);
  await expect(department).not.toHaveValue(w.people.id);
  await expect(personPicker).toHaveCount(0);
  await expect(manage).toHaveCount(0);
  await expect(owner.getByRole("heading", {name:/Access for/})).toHaveCount(0);
  await department.selectOption(w.people.id);
  await expect(manage).toBeVisible();
  await personPicker.selectOption(w.outsider.id);
  await expect(owner.getByRole("heading", {name:/Access for/})).toHaveCount(0);
  await expect(manage).toHaveCount(0);
  await owner.getByRole("button", { name: "Review access" }).click();
  await expect(owner.getByRole("heading", {name: `Access for ${w.outsider.name}`})).toBeVisible();
  const review = owner.url();
  const summary = owner.locator("summary").filter({ hasText: "Onboarding and offboarding" });
  await expect(summary).toContainText("2 denied");
  await owner.setViewportSize({ width: 375, height: 812 });
  await manage.click();
  await expect(owner.getByRole("heading", { name: w.outsider.name, exact: true })).toBeVisible();
  await expect(owner.getByText(/Can read and edit process maps/)).toBeVisible();
  await expect(owner.getByText(/Can complete assigned transition tasks/)).toBeVisible();
  await owner.getByRole("radio", { name: /^Admin/ }).check();
  await expect(owner.getByText(/Can manage members, configure resources/)).toBeVisible();
  await owner.getByRole("radio", { name: /^Member/ }).check();
  const organize = owner.getByRole("checkbox", {name:"Can organize apps"});
  await organize.check();
  await expect(owner.getByText(/Can organize apps owned by others/)).toBeVisible();
  await organize.uncheck();
  expect(await owner.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  const preview = await owner.locator(".membership-preview").boundingBox();
  const save = await owner.getByRole("button", { name: "Add member" }).boundingBox();
  expect(preview!.y + preview!.height).toBeLessThanOrEqual(save!.y);
  await unavailable(person, tool);
  await expect(owner.getByRole("radio", { name: /^Member/ })).toBeChecked();
  await expect(owner.getByRole("checkbox", { name: "Can organize apps" })).not.toBeChecked();
  await owner.getByRole("button", { name: "Add member" }).click();
  await expect(owner.getByText("Member added.", { exact: true })).toBeVisible();
  await owner.getByRole("link", { name: `Review access for ${w.outsider.name}`, exact: true }).click();
  await expect(owner).toHaveURL(review);
  await expect(owner.getByRole("heading", {name: `Access for ${w.outsider.name}`})).toBeVisible();
  await expect(summary).toContainText("1 denied · 1 conditional");
  await person.goto(tool);
  await expect(person.getByText("You have no open transition tasks.")).toBeVisible();
  await unavailable(person, tool + "?new=onboarding");
  await unavailable(person, "/admin/permissions");

  await admin.goto(review);
  await admin.getByRole("link", {name:/Manage members/}).click();
  await expect(admin.getByRole("heading", { name: w.outsider.name, exact: true })).toBeVisible();
  const editor = admin.url();
  await admin.getByRole("button", {name:"Remove from department"}).click();
  await expect(admin.getByText(/Removing membership ends access/)).toBeVisible();
  await admin.getByRole("button", {name:"Keep member"}).click();
  await expect(admin.getByRole("heading", { name: w.outsider.name, exact: true })).toBeFocused();
  await person.goto(tool);
  await expect(person.getByText("You have no open transition tasks.")).toBeVisible();
  await admin.getByRole("button", {name:"Remove from department"}).click();
  await admin.getByRole("button", {name:"Remove member"}).click();
  await expect(admin.getByText("Member removed.", {exact:true})).toBeVisible();
  await unavailable(person, tool);
  await admin.getByRole("link", { name:"Department access", exact:true }).click();
  await expect(admin.getByRole("heading", {name:"Department membership"})).toBeVisible();
  await unavailable(admin, review);
  await admin.goto(editor);
  await expect(admin.getByRole("heading", { name: "Members", exact: true })).toBeVisible();
  await expect(admin.getByText(w.outsider.name, { exact: true })).toHaveCount(0);
  await owner.goto(review);
  await expect(summary).toContainText("2 denied");
});

test("Members still supports account search and editing without a permissions review", async ({ workspace: w, signIn }) => {
  const admin = await signIn(w.hr);
  await admin.goto(`/modules/${w.people.id}/settings?tab=members`);
  await admin.getByRole("button", { name: "Add member" }).click();
  await admin.getByRole("searchbox", { name: "Search accounts" }).fill(w.outsider.name);
  await admin.getByRole("button", { name: new RegExp(w.outsider.name) }).click();
  await expect(admin.getByText(/Can read and edit process maps/)).toBeVisible();
  await admin.getByRole("button", { name: "Add member" }).click();
  await admin.getByRole("button", { name: `Edit access for ${w.outsider.name}` }).click();
  await admin.getByRole("checkbox", { name: "Can organize apps" }).check();
  await expect(admin.getByText(/Can organize apps owned by others/)).toBeVisible();
  await admin.getByRole("button", { name: "Save access" }).click();
  await expect(admin.getByText("Access updated.", { exact: true })).toBeVisible();
  await admin.getByRole("link", { name: `Review access for ${w.outsider.name}` }).click();
  await expect(admin.getByRole("heading", { name: `Access for ${w.outsider.name}` })).toBeVisible();
  await expect(admin.getByText("Granted by the department’s Organize apps setting.")).toBeVisible();
});
