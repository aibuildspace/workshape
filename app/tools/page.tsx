import Link from "next/link";
import { BookOpen, BriefcaseBusiness, ChartNoAxesCombined, ChartPie, ClipboardCheck, Files,
  FileCheck2, Landmark, ListChecks, Network, Receipt, Users, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { LibraryDirectory, type LibraryItem } from "@/components/library-directory";
import { LibraryNav } from "@/components/library-nav";
import { Shell } from "@/components/shell";
import { departmentQuery } from "@/lib/department-navigation";
import { financeToolCatalog } from "@/lib/finance";
import { lifecycleDepartments } from "@/lib/hr-lifecycle";
import { modulePlacements } from "@/lib/module-setup";
import { listTools } from "@/lib/organisation";
import { canUsePayrollPayments, payrollDepartments } from "@/lib/payroll";
import { teamToolCatalog } from "@/lib/team-tools";
import { requireActor } from "@/lib/web-auth";
import { recruitmentDepartments } from "@/lib/recruitment";
import { libraryToolManifest, lifecycleToolManifest, recruitmentToolManifest } from "@/lib/tool-manifests";

const toolIcons: Record<string, LucideIcon> = {
  recruitment: BriefcaseBusiness, "employee-lifecycle": Users, "organisation-chart": Network,
  "payroll-handoff": Wallet, "payroll-payments": Landmark, "action-tracker": ListChecks,
  "document-registry": Files, "document-review": FileCheck2, "finance-actuals": BookOpen,
  "finance-forecast": ChartNoAxesCombined, "finance-planner": ChartPie, "finance-spend-tool": Receipt,
  "finance-close": ClipboardCheck,
};

export default async function ToolsPage({ searchParams }: PageProps<"/tools">) {
  const actor = await requireActor();
  const query = departmentQuery((await searchParams).q);
  const modules = modulePlacements(actor);
  const catalog: Omit<LibraryItem, "icon">[] = [
    ...recruitmentDepartments(actor).map((department) => ({ id: "recruitment", department, name: recruitmentToolManifest.name,
      description: recruitmentToolManifest.description, href: `/recruitment/${department.id}`,
      searchTerms: ["candidates", "hiring", "careers", "applications"] })),
    ...listTools(actor).map((tool) => ({
      ...tool, searchTerms: [tool.objectName, ...modules.filter((module) => module.toolIds.includes(tool.id)).map(({ name }) => name)],
      related: <Link className="text-link" href="/objects/employees">{tool.objectName}</Link>,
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
      id, name, description, department: { id: domainId, name: domainName }, searchTerms: [objectName],
      href: `/team/${domainId}?view=${id === "action-tracker" ? "actions" : id === "document-registry" ? "registry" : "documents"}`,
    })),
  ];
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading catalog-heading"><h1>Tools</h1></header>
    <LibraryNav section="tools" />
    <LibraryDirectory kind="tools" query={query} items={catalog.map((item) => ({ ...item, icon: toolIcons[item.id] ?? Wrench }))} />
  </Shell>;
}
