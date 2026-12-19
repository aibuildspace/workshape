import type { Actor } from "./accounts";
import { reportNames } from "./finance-report-fields";
import { mapLookup, matchingMaps } from "./map-enhancement";
import { mapDirectory } from "./process-landscape";
import { processTitle, ruleLabel } from "./process";
import { missingReports, reportAliases, toolDirectory } from "./tool-directory";
import { listAssignedWork } from "./work-queue";
import { listCases, listPublishedProcesses } from "./workflow";

export type WorkspaceLink = { name: string; href: string; department?: string };
export type WorkspaceLookup = { answer: string; destinations?: WorkspaceLink[]; showWorkQueue?: boolean };

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?]+$/, "");
const lookupPrefix = /^(?:(?:can|could|would) you |how (?:can|do) i |where (?:can|do) i )?(?:please )?(?:show(?: me)?|open|find|view|run|see|access|get|take me to|go to|where is|where['’]s) /;
const article = /^(?:a|an|the|my|our) /;

// Match explicit navigation requests against the current actor's catalog. No URLs
// come from chat history or model output, and no tool records go to a model.
export function workspaceLookup(actor: Actor, question: string): WorkspaceLookup | undefined {
  const text = normalize(question);
  const target = text.replace(lookupPrefix, "").replace(article, "");
  if (/^(?:what needs my attention|what(?:'s| is) (?:assigned to me|on my plate|in my (?:work )?queue)|work queue|assigned work|pending approvals|work items)$/.test(target)) {
    const count = listAssignedWork(actor, listCases(actor)).length;
    return { answer: count ? `You have ${count} assigned ${count === 1 ? "item" : "items"} in Needs action.` :
      "You have no assigned items in Needs action.", showWorkQueue: true };
  }

  const requestedMap = mapLookup(question);
  if (requestedMap) {
    const { departments, maps } = mapDirectory(actor);
    const matches = matchingMaps(requestedMap, departments, maps);
    if (!matches.length || matches.length > 5) return {
      answer: matches.length ? "Choose the map in the process library." : "I couldn’t find an accessible map with that name.",
      destinations: [{ name: "Browse processes", href: "/maps" }],
    };
    return { answer: matches.length === 1 ? "Open the saved map below." : "Which map do you mean?",
      destinations: matches.map(map => ({ name: map.name, department: departments.find(d => d.id === map.domainId)?.name,
        href: `/modules/${map.domainId}/maps/${map.id}` })) };
  }

  const approval = /^who (?:approves|reviews|can approve) (.+)$/.exec(text)?.[1]?.replace(article, "");
  if (approval) {
    const subject = approval.replace(/ (?:form|app)$/, "");
    const forms = listPublishedProcesses().filter(({ definition }) => {
      const title = normalize(processTitle(definition.name));
      return title === subject || title.replace(/ requests?$/, "") === subject;
    });
    if (forms.length) {
      const { definition } = forms[0];
      const routing = definition.escalation ? `The manager reviews first. HR also reviews when ${ruleLabel(definition)}.` : ruleLabel(definition);
      return { answer: forms.length === 1 ? `${processTitle(definition.name)} · ${routing}` : "Which published form do you mean?",
        destinations: forms.slice(0, 5).map(({ id, definition }) => ({ name: processTitle(definition.name), href: `/processes/${id}/request` })) };
    }
    if (!/^(?:purchases?|purchase requests?|spend(?:ing)?(?: requests?)?)$/.test(subject)) return;
  }
  const name = target.replace(/ (?:report|tool)$/, "");
  const report = Object.entries(reportAliases).find(([, terms]) => terms.some(term => normalize(term) === name))?.[0] as keyof typeof reportNames | undefined;
  const reports = !!report || target === "financial reports";
  if (!approval && !reports && !lookupPrefix.test(text) && !target.endsWith(" tool")) return;
  const catalog = toolDirectory(actor);
  const destinations: WorkspaceLink[] = catalog.filter(tool => approval ? tool.id === "finance-spend-tool" :
    reports ? tool.id === "finance-reports" : normalize(tool.name) === name || normalize(tool.name) === target)
    .map(tool => ({ name: report ? reportNames[report] : tool.name, department: tool.department?.name,
      href: report ? tool.href + "&report=" + report : tool.href }));
  const missing = reports ? missingReports(actor, catalog) : [];
  for (const item of missing) destinations.push({ name: item.title, href: item.href, department: item.department.name });
  if (!destinations.length) {
    if (!reports && !approval && !target.endsWith(" tool")) return;
    return { answer: "I couldn’t find a matching tool you can access. Check Tools or ask your department admin.",
      destinations: [{ name: "Browse tools", href: "/tools" }] };
  }
  const answer = approval ? "In Spend requests, department admins review purchases against the available approved budget." :
    missing.length === 1 && destinations.length === 1 ? "Financial reports aren’t enabled here. " + missing[0].description :
    destinations.length > 1 ? "Choose a department." : "Open the tool below.";
  if (destinations.length > 5) return { answer: "Several departments match. Choose one in Tools.",
    destinations: [{ name: "Browse tools", href: "/tools" }] };
  return { answer, destinations };
}
