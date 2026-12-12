import assert from "node:assert/strict";
import test from "node:test";
import { appRegisterFiltersFrom, appRegisterResourceHref, appRegisterReturn } from "../src/lib/app-register";
import { catalogSearch, departmentBackHref, departmentDirectoryHref, withDepartmentContext } from "../src/lib/department-navigation";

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
  assert.equal(back?.label, "App map");
  assert.deepEqual(searchParams(back!.href), { view: "map", process: "app-1", q: "People & payroll", status: "needs-publishing" });
  assert.equal(appRegisterReturn({ from: "//example.invalid", appStatus: "unexpected" }), undefined);
});

test("following a department map result preserves the filter and directory search", () => {
  const href = withDepartmentContext("/modules/dept-1/maps/map-1", {
    departmentView: "library", departmentQuery: "handoff tax", departmentFilter: "processes", directoryQuery: "Finance",
  });
  const back = departmentBackHref("dept-1", "processes", searchParams(href));
  assert.deepEqual(searchParams(back), { view: "library", q: "handoff tax", filter: "processes", directoryQuery: "Finance" });
  assert.equal(departmentDirectoryHref(searchParams(back).directoryQuery), "/modules?q=Finance");
});
