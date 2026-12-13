import assert from "node:assert/strict";
import test from "node:test";
import { appRegisterFiltersFrom, appRegisterResourceHref, appRegisterReturn } from "../src/lib/app-register";
import { catalogSearch, departmentBackHref, departmentDirectoryHref, departmentSettingsHref, withDepartmentContext } from "../src/lib/department-navigation";
import { toolBack, toolContext, withToolContext } from "../src/lib/tool-navigation";

function searchParams(href: string) {
  return Object.fromEntries(new URL(href, "http://localhost").searchParams);
}

test("catalog search matches every word across resource fields", () => {
  const matches = catalogSearch("  SITE\tapproval ");
  assert.equal(matches("Approval flow", "Review site allocations"), true);
  assert.equal(matches("Approval flow", "Review overseas allocations"), false);
});

test("returning from an app keeps register filters and the selected map node", () => {
  const filters = appRegisterFiltersFrom({ q: "People & payroll", status: "needs-publishing" });
  const params = searchParams(appRegisterResourceHref("/processes/app-1/edit?saved=draft", filters, "app-map"));
  assert.equal(params.saved, "draft");
  const back = appRegisterReturn(params, "app-1");
  assert.equal(back?.label, "Form map");
  assert.deepEqual(searchParams(back!.href), { view: "map", process: "app-1", q: "People & payroll", status: "needs-publishing" });
  assert.equal(appRegisterReturn({ from: "//example.invalid", appStatus: "unexpected" }), undefined);
});

test("returning from a request form editor keeps the management view and filters", () => {
  const filters = appRegisterFiltersFrom({ q: "Leave", status: "needs-publishing" });
  const params = searchParams(appRegisterResourceHref("/processes/app-1/edit", filters, "app-manage"));
  const back = appRegisterReturn(params);
  assert.equal(back?.label, "Manage forms");
  assert.deepEqual(searchParams(back!.href), { view: "manage", q: "Leave", status: "needs-publishing" });
});

test("following a department map result preserves the filter and directory search", () => {
  const href = withDepartmentContext("/modules/dept-1/maps/map-1", {
    departmentView: "library", departmentQuery: "handoff tax", departmentFilter: "processes", directoryQuery: "Finance",
    directoryScope: "member",
  });
  const back = departmentBackHref("dept-1", "processes", searchParams(href));
  assert.deepEqual(searchParams(back), { view: "library", q: "handoff tax", filter: "processes", directoryQuery: "Finance", directoryScope: "member" });
  assert.equal(departmentDirectoryHref(searchParams(back).directoryQuery, searchParams(back).directoryScope), "/modules?q=Finance&scope=member");
  assert.equal(departmentDirectoryHref("", "unexpected"), "/modules");
  assert.deepEqual(searchParams(departmentBackHref("dept-1", "library", { departmentView: "apps" })), { view: "apps" });
});

test("a tool keeps the directory search as you switch views", () => {
  const target = withToolContext("/finance/department?view=actuals", { toolQuery: "  ledger & budgets  " });
  const tab = withToolContext("/finance/department?view=budgets#comparison", toolContext(searchParams(target)));
  assert.equal(new URL(tab, "http://localhost").hash, "#comparison");
  assert.equal(searchParams(tab).view, "budgets");
  assert.deepEqual(toolBack(searchParams(tab)), { href: "/tools?q=ledger+%26+budgets", label: "Tools", section: "tools" });
  assert.equal(toolBack({ toolQuery: ["ledger", "budgets"] }).href, "/tools");
});

test("a tool entered from a department returns to its original search and view", () => {
  const target = withToolContext("/team/department?view=registry", {
    departmentView: "library", departmentFilter: "library", departmentQuery: "Policy", directoryScope: "member",
  });
  const back = toolBack(searchParams(target), { id: "department", name: "People Operations" });
  assert.equal(back.section, "modules");
  assert.equal(back.label, "Department search");
  assert.deepEqual(searchParams(back.href), { view: "library", q: "Policy", filter: "library", directoryScope: "member" });
});

test("department settings keeps its tab and the original department search", () => {
  const href = departmentSettingsHref("people", "tools", { departmentView: "library", departmentQuery: "Chart & roles",
    departmentFilter: "library", directoryScope: "member" });
  assert.equal(new URL(href, "http://localhost").pathname, "/modules/people/settings");
  assert.equal(searchParams(href).tab, "tools");
  assert.deepEqual(searchParams(departmentBackHref("people", "apps", searchParams(href))),
    { view: "library", filter: "library", q: "Chart & roles", directoryScope: "member" });
});
