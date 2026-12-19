import { listReports } from "@/lib/report-builder";
import { reportHref } from "@/lib/report-fields";
import Link from "next/link";
import { ChartColumn, Database, Files, ListChecks, UserSearch, Users } from "lucide-react";
import { Shell } from "@/components/shell";
import { LibraryDirectory, type LibraryItem } from "@/components/library-directory";
import { LibraryNav } from "@/components/library-nav";
import { listAgents } from "@/lib/agents";
import { departmentQuery } from "@/lib/department-navigation";
import { financeObjectCatalog } from "@/lib/finance";
import { modulePlacements } from "@/lib/module-setup";
import { listObjects } from "@/lib/organisation";
import { recruitmentDepartments } from "@/lib/recruitment";
import { teamToolCatalog } from "@/lib/team-tools";
import { teamToolHref } from "@/lib/team-views";
import { requireActor } from "@/lib/web-auth";

export default async function ObjectsPage({ searchParams }: PageProps<"/objects">) {
  const actor = await requireActor();
  const query = departmentQuery((await searchParams).q);
  const modules = modulePlacements(actor);
  const agents = listAgents(actor);
  const teamTools = teamToolCatalog(actor);
  // Review and registry share one set of files. Prefer the registry when available.
  const teamObjects = teamTools.filter((tool) => tool.id === "document-registry" ||
    !teamTools.some((other) => other.domainId === tool.domainId && other.objectId === tool.objectId &&
      other.id === "document-registry"));
  const items: LibraryItem[] = [
    ...listObjects(actor).map((object) => {
      const placements = modules.filter((module) => module.objectIds.includes(object.id));
      return {
        ...object, icon: Users, searchTerms: placements.map((module) => module.name),
        related: <>{placements.map((module) => <Link className="text-link" href={module.href} key={module.id}>{module.name}</Link>)}
          <Link className="text-link" href="/templates?from=library">Add to a department</Link></>,
      };
    }),
    ...listReports(actor).map(({id,title,mine,source,version,published,creator})=>({
      id:"report-"+id,name:title,icon:ChartColumn,href:reportHref(id),department:source.department,
      description:[mine && version!==published ? "Private draft" : "Published report","v"+version,source.label,creator].join(" · "),
      searchTerms:["report","AI report builder"],
    })),
    ...financeObjectCatalog(actor).map(({ id, name, description, domain, href }) => ({
      id, name, description, icon: Database, department: domain, href,
    })),
    ...recruitmentDepartments(actor).map((department) => ({
      id: "candidates", name: "Candidates", icon: UserSearch, department, href: `/recruitment/${department.id}`,
      description: "Private profiles, applications, recruitment stages, and recorded conversations.",
    })),
    ...teamObjects.map((tool) => ({
      id: tool.objectId, name: tool.objectName, department: { id: tool.domainId, name: tool.domainName },
      icon: tool.id === "action-tracker" ? ListChecks : tool.objectId === "review-documents" ? Files : Database,
      description: tool.objectDescription,
      href: teamToolHref(tool.domainId, tool.id),
    })),
  ];
  if (agents.length) {
    const related = agents.map((agent) => <Link key={agent.id} className="text-link" href={`/agents/${agent.id}`}>
      {agent.name} · {agent.moduleName}</Link>);
    const searchTerms = agents.flatMap((agent) => [agent.name, agent.moduleName]);
    items.push(
      { id: "contracts", name: "Contracts", description: "Uploaded source files for contract agents", icon: Files, related, searchTerms },
      { id: "obligations", name: "Obligations", description: "Human-approved records linked to source files", icon: ListChecks, related, searchTerms },
    );
  }
  return <Shell actor={actor} section="objects">
    <header className="workspace-heading catalog-heading"><h1>Objects</h1></header>
    <LibraryNav section="objects" />
    <LibraryDirectory kind="objects" query={query} items={items} />
  </Shell>;
}
