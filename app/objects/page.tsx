import Link from "next/link";
import { Shell } from "@/components/shell";
import { requireActor } from "@/lib/web-auth";
import { listObjects } from "@/lib/organisation";
import { modulePlacements } from "@/lib/module-setup";
import { listAgents } from "@/lib/agents";
import { LibraryNav } from "@/components/library-nav";
import { financeObjectCatalog } from "@/lib/finance";
import { teamToolCatalog } from "@/lib/team-tools";
import { recruitmentDepartments } from "@/lib/recruitment";

export default async function ObjectsPage() {
  const actor = await requireActor();
  const objects = listObjects(actor);
  const modules = modulePlacements(actor);
  const agents = listAgents(actor);
  const financeObjects = financeObjectCatalog(actor);
  const teamTools = teamToolCatalog(actor);
  const teamObjects = teamTools.filter((tool) => tool.id === "document-registry" ||
    !teamTools.some((other) => other.domainId === tool.domainId && other.objectId === tool.objectId &&
      other.id === "document-registry"));
  return <Shell actor={actor} section="objects">
    <header className="workspace-heading catalog-heading"><h1>Objects</h1></header>
    <LibraryNav section="objects" />
    <div className="object-tool-grid">{objects.map((object) => <article className="panel object-tool-card" key={object.id}>
      <span className="object-tool-type">Object</span><h2>{object.name}</h2><p>{object.description}</p>
      <p className="object-tool-source">Shown in departments: {modules.filter((module) => module.objectIds.includes(object.id)).length ?
        modules.filter((module) => module.objectIds.includes(object.id)).map((module, index) => <span key={module.id}>
          {index > 0 ? ", " : ""}<Link href={module.href}>{module.name}</Link></span>) : "None yet"}</p>
      <Link className="button button-primary" href={object.href}>Open employee list</Link>
      <Link className="text-link" href="/templates">Add to a department</Link>
    </article>)}</div>
    {agents.length > 0 && <div className="object-tool-grid">{[
      { id: "contracts", name: "Contracts", description: "Uploaded source files for contract agents" },
      { id: "obligations", name: "Obligations", description: "Human-approved records linked to source files" },
    ].map((object) => <article className="panel object-tool-card" key={object.id}>
      <span className="object-tool-type">Object</span><h2>{object.name}</h2><p>{object.description}</p>
      <p className="object-tool-source">Available in: {Array.from(new Set(agents.map((agent) => agent.moduleName))).join(", ")}</p>
      <ul className="module-resource-list">{agents.map((agent) => <li key={agent.id}>
        <Link className="text-link" href={`/agents/${agent.id}`}>{agent.name}</Link><small>{agent.moduleName}</small>
      </li>)}</ul>
    </article>)}</div>}
    {financeObjects.length > 0 && <div className="object-tool-grid">{financeObjects.map((object) => <article className="panel object-tool-card" key={`${object.domain.id}:${object.id}`}>
      <span className="object-tool-type">{object.domain.name}</span><h2>{object.name}</h2><p>{object.description}</p>
      <Link className="button button-primary" href={`/finance/${object.domain.id}?view=${object.view}`}>Open object</Link>
    </article>)}</div>}
    {recruitmentDepartments(actor).length > 0 && <div className="object-tool-grid">{recruitmentDepartments(actor).map((department) => <article className="panel object-tool-card" key={department.id}>
      <span className="object-tool-type">{department.name}</span><h2>Candidates</h2><p>Private profiles, applications, recruitment stages, and recorded conversations.</p>
      <Link className="button button-primary" href={`/recruitment/${department.id}`}>Open candidates</Link>
    </article>)}</div>}
    {teamObjects.length > 0 && <div className="object-tool-grid">{teamObjects.map((tool) => <article className="panel object-tool-card" key={`${tool.domainId}:${tool.id}`}>
      <span className="object-tool-type">{tool.domainName}</span><h2>{tool.objectName}</h2>
      <p>{tool.id === "action-tracker" ? "Assigned actions and completion history." : "Versioned files, comments, and review decisions."}</p>
      <Link className="button button-primary" href={`/team/${tool.domainId}?view=${tool.id === "action-tracker" ? "actions" :
        tool.id === "document-registry" ? "registry" : "documents"}`}>Open object</Link>
    </article>)}</div>}
  </Shell>;
}
