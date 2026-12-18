import type { Actor } from "./accounts";
import { db } from "./db";
import { financeObjectCatalog, financeToolCatalog } from "./finance";
import { payrollDepartments } from "./payroll";
import { recruitmentDepartments } from "./recruitment";
import { teamToolCatalog } from "./team-tools";
import { canReadDomain } from "./workflow";

// The department directory and map use the same destinations. Only look up
// IDs from the department's current placements, never URLs from map content.
export function departmentLibraryLinks(actor: Actor, domainId: string) {
  const links = new Map<string, string>();
  links.set("tool:organisation-chart", `/tools/organisation-chart?module=${domainId}`);
  links.set("object:employees", `/objects/employees?module=${domainId}`);
  if (!canReadDomain(actor, domainId)) return links;

  links.set("tool:employee-lifecycle", `/hr/${domainId}`);
  if (recruitmentDepartments(actor).some(({ id }) => id === domainId)) {
    links.set("tool:recruitment", `/recruitment/${domainId}`);
    links.set("object:recruitment-candidates", `/recruitment/${domainId}`);
  }
  if (payrollDepartments(actor).some(({ id }) => id === domainId)) {
    links.set("tool:payroll-handoff", `/payroll/${domainId}`);
    links.set("object:payroll-batches", `/payroll/${domainId}`);
  }
  for (const item of financeToolCatalog(actor)) {
    if (item.domain.id === domainId) links.set(`tool:${item.id}`, `/finance/${domainId}?view=${item.view}`);
  }
  for (const item of financeObjectCatalog(actor)) {
    if (item.domain.id === domainId) links.set(`object:${item.id}`, `/finance/${domainId}?view=${item.view}`);
  }
  for (const tool of teamToolCatalog(actor)) {
    if (tool.domainId !== domainId) continue;
    const view = tool.id === "action-tracker" ? "actions" : tool.id === "document-registry" ? "registry" : "documents";
    const href = `/team/${domainId}?view=${view}`;
    links.set(`tool:${tool.id}`, href);
    // Both document tools share a single object. Prefer the registry.
    const key = `object:${tool.objectId}`;
    if (tool.id === "document-registry" || !links.has(key)) links.set(key, href);
  }
  return links;
}

export function agentObjectLinks(actor: Actor, domainId: string, objectId: string) {
  const anchor = objectId === "contracts" ? "agent-upload" : objectId === "obligations" ? "agent-output" : null;
  if (!anchor || !canReadDomain(actor, domainId)) return [];
  const agents = db().prepare(`SELECT a.id, a.name FROM agent_definitions a
    JOIN agent_object_links l ON l.agent_id = a.id
    WHERE a.domain_id = ? AND l.object_id = ? ORDER BY a.name`).all(domainId, objectId) as { id: string; name: string }[];
  return agents.map(({ id, name }) => ({ id, name, href: `/agents/${id}#${anchor}` }));
}
