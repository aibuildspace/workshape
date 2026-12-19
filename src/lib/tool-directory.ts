import { assistantEnabled } from "@/lib/assistant-settings";
import { reportBuilderEnabled } from "./report-settings";
import { reportPath } from "./report-fields";
import { departmentSettingsHref } from "./department-navigation";
import { reportNames } from "./finance-report-fields";
import { canManageDomain } from "./workflow";
import type { Actor } from "./accounts";
import { financeToolCatalog } from "./finance";
import { lifecycleDepartments } from "./hr-lifecycle";
import { modulePlacements } from "./module-setup";
import { listTools } from "./organisation";
import { canUsePayrollPayments, payrollDepartments } from "./payroll";
import { teamToolCatalog } from "./team-tools";
import { teamToolHref } from "./team-views";
import { recruitmentDepartments } from "./recruitment";
import { libraryToolManifest, lifecycleToolManifest, recruitmentToolManifest } from "./tool-manifests";

export type DirectoryTool = {
  id: string; name: string; description: string; href: string; department?: { id: string; name: string };
  searchTerms?: string[]; employeeList?: string;
};

export function toolDirectory(actor: Actor): DirectoryTool[] {
  const modules = modulePlacements(actor);
  return [
    ...(assistantEnabled() ? [{id:"ask-a-question",name:"Ask a question",href:"/tools/ask-a-question",
      description:"Explain a report, see the key finding in a chart and check the records behind it.",
      searchTerms:["enterprise","assistant","Ask Daywide","reports","sources","analytics","charts","headcount","expenses"]}] : []),
    ...(reportBuilderEnabled() ? [{id:"report-builder",name:"AI report builder",href:reportPath,
      description:"Build a live report from records you can access. Draft with AI or choose fields yourself.",
      searchTerms:["enterprise","reporting","analytics","charts","headcount","reports"]}] : []),
    ...recruitmentDepartments(actor).map((department) => ({ id: "recruitment", department, name: recruitmentToolManifest.name,
      description: recruitmentToolManifest.description, href: `/recruitment/${department.id}`,
      searchTerms: ["candidates", "hiring", "careers", "applications"] })),
    ...listTools(actor).map((tool) => ({
      ...tool, searchTerms: [tool.objectName, ...modules.filter((module) => module.toolIds.includes(tool.id)).map(({ name }) => name)],
      employeeList: tool.objectName,
    })),
    ...lifecycleDepartments(actor).map((department) => ({
      id: "employee-lifecycle", department, name: lifecycleToolManifest.name,
      description: lifecycleToolManifest.description,
      href: `/hr/${department.id}`,
    })),
    ...payrollDepartments(actor).map((department) => ({ id: "payroll-handoff", department, name: libraryToolManifest("payroll-handoff").name,
      description: libraryToolManifest("payroll-handoff").description, href: `/payroll/${department.id}` })),
    ...financeToolCatalog(actor).map(({ id, name, description, domain: department, view, objectName }) => ({
      id, name, description, department, searchTerms: [objectName],
      href: `/finance/${department.id}?view=${view}`,
    })),
    ...modules.filter(({ id }) => canUsePayrollPayments(actor, id)).map((department) => ({
      id: "payroll-payments", department, name: "Payroll payments",
      description: "Review payroll batches and record completed payments.", href: `/finance/${department.id}/payroll`,
    })),
    ...teamToolCatalog(actor).map(({ id, name, description, domainId, domainName, objectName }) => ({
      id, name, description, department: { id: domainId, name: domainName },
      searchTerms: [objectName, ...Object.values(libraryToolManifest(id).skills).map(({ name }) => name)],
      href: teamToolHref(domainId, id),
    })),
  ];
}

export const reportAliases: Record<keyof typeof reportNames, string[]> = {
  dashboard: ["executive dashboard", "finance dashboard", "expense trends"],
  costs: ["cost breakdown", "cost centres", "cost centers", "expenses by team", "costs by division"],
  ledger: ["GL", "G/L", "general ledger", "general ledger balances"],
  cash: ["cashflow", "cash flow"], profit: ["P&L", "profit and loss"], trial: ["trial balance"], balance: ["balance sheet"],
};
export const reportTerms = [...Object.values(reportAliases).flat(), ...Object.values(reportNames), "general ledger report"];

// A setup suggestion is never an installed tool or a pinnable shortcut.
export function missingReports(actor: Actor, catalog: DirectoryTool[]) {
  const installed = new Set(catalog.filter(item => item.id === "finance-reports").map(item => item.department?.id));
  return catalog.flatMap(({ id, department, href }) => {
    if (id !== "finance-actuals" || !department || installed.has(department.id)) return [];
    const admin = canManageDomain(actor, department.id);
    return [{ department, admin, title: admin ? "Set up reports" : "View postings",
      href: admin ? departmentSettingsHref(department.id, "tools") + "#tool-finance-suite" : href + "&postings=1#finance-ledger-postings",
      description: admin ? "For general ledger balances and statements, select Add missing tools under Finance tools." :
        "Ask a department admin to enable general ledger balances and statements." }];
  });
}
