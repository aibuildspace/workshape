import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LibraryDirectory, type LibraryItem } from "@/components/library-directory";
import { LibraryNav } from "@/components/library-nav";
import { Shell } from "@/components/shell";
import { PinTool } from "@/components/sidebar-shortcuts";
import { departmentQuery } from "@/lib/department-navigation";
import { sidebarSettings, toolShortcut } from "@/lib/sidebar";
import { missingReports, reportTerms, toolDirectory } from "@/lib/tool-directory";
import { withToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";

export default async function ToolsPage({ searchParams }: PageProps<"/tools">) {
  const actor = await requireActor();
  const query = departmentQuery((await searchParams).q);
  const catalog = toolDirectory(actor);
  const pinned = new Set(sidebarSettings(actor).items.map(item => item.key));
  const items: LibraryItem[] = catalog.map(item => {
    const shortcut = toolShortcut(item);
    const reports = item.id === "finance-reports";
    return { ...item, featured: reports || item.id === "report-builder" || item.id === "ask-a-question",
      searchTerms: reports ? reportTerms : item.searchTerms,
      pin: <PinTool item={shortcut} pinned={pinned.has(shortcut.key)} />,
      related: reports ? <>
        <Link className="directory-action" href={withToolContext(item.href + "&report=ledger", { toolQuery: query })}>
          General ledger (GL) <ArrowRight aria-hidden="true" />
        </Link>
        <Link className="text-link" href={withToolContext(item.href + "&report=dashboard", { toolQuery: query })}>
          Executive dashboard
        </Link>
        <Link className="text-link" href={withToolContext(item.href + "&report=costs", { toolQuery: query })}>
          Cost breakdown
        </Link>
      </> :
        item.employeeList && <Link className="text-link" href="/objects/employees">{item.employeeList}</Link> };
  });

  for (const { department, admin, title, href, description } of missingReports(actor, catalog)) {
    items.push({
      id: "finance-reports", department, name: "Financial reports",
      featured: true, needsSetup: true, searchTerms: reportTerms, description,
      related: <Link className="directory-action" href={admin ? href : withToolContext(href, { toolQuery: query })}>
        {title} <ArrowRight aria-hidden="true" />
      </Link>,
    });
  }
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading catalog-heading"><h1>Tools</h1></header>
    <LibraryNav section="tools" />
    <LibraryDirectory kind="tools" query={query} items={items} />
  </Shell>;
}
