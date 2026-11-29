import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireActor } from "@/lib/web-auth";
import { listTools } from "@/lib/organisation";
import { modulePlacements } from "@/lib/module-setup";
import { LibraryNav } from "@/components/library-nav";
import { financeToolCatalog } from "@/lib/finance";
import { teamToolCatalog } from "@/lib/team-tools";

export default async function ToolsPage() {
  const actor = await requireActor();
  const tools = listTools(actor);
  const modules = modulePlacements(actor);
  const financeTools = financeToolCatalog(actor);
  const teamTools = teamToolCatalog(actor);
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading"><div><h1>Tools</h1><p>Ways to explore and work with shared objects.</p></div></header>
    <LibraryNav section="tools" />
    <div className="object-tool-grid">{tools.map((tool) => <article className="panel object-tool-card" key={tool.id}>
      <span className="object-tool-type">Tool</span><h2>{tool.name}</h2><p>{tool.description}</p>
      <p className="object-tool-source">Linked object: <Link href="/objects/employees">{tool.objectName}</Link></p>
      <p className="object-tool-source">In departments: {modules.filter((module) => module.toolIds.includes(tool.id)).length ?
        modules.filter((module) => module.toolIds.includes(tool.id)).map((module, index) => <span key={module.id}>
          {index > 0 ? ", " : ""}<Link href={module.href}>{module.name}</Link></span>) : "None yet"}</p>
      <Link className="button button-primary" href={tool.href}>Open organisation chart</Link>
      <Link className="text-link" href="/templates">Add to a department</Link>
    </article>)}</div>
    {financeTools.length > 0 && <div className="object-tool-grid">{financeTools.map((tool) => <article className="panel object-tool-card" key={`${tool.domain.id}:${tool.id}`}>
      <span className="object-tool-type">{tool.domain.name}</span><h2>{tool.name}</h2><p>{tool.description}</p>
      <p className="object-tool-source">Linked objects: {tool.objectName}</p>
      <Link className="button button-primary" href={`/finance/${tool.domain.id}?view=${tool.view}`}>Open tool</Link>
    </article>)}</div>}
    {teamTools.length > 0 && <div className="object-tool-grid">{teamTools.map((tool) => <article className="panel object-tool-card" key={`${tool.domainId}:${tool.id}`}>
      <span className="object-tool-type">{tool.domainName}</span><h2>{tool.name}</h2><p>{tool.description}</p>
      <p className="object-tool-source">Linked object: {tool.objectName}</p>
      <Link className="button button-primary" href={`/team/${tool.domainId}?view=${tool.id === "action-tracker" ? "actions" :
        tool.id === "document-registry" ? "registry" : "documents"}`}>Open tool</Link>
    </article>)}</div>}
  </Shell>;
}
