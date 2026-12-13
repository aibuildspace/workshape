import Link from "next/link";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { departmentBackHref, departmentBackLabel } from "@/lib/department-navigation";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { AgentWorkspace } from "@/components/agent-workspace";
import { agentDetail } from "@/lib/agents";
import { agentResourceCatalog } from "@/lib/resource-links";
import { requireActor } from "@/lib/web-auth";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";

export default async function AgentPage({ params, searchParams }: PageProps<"/agents/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const context = await searchParams;
  let agent;
  try { agent = agentDetail(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const resources = agentResourceCatalog(actor, id);
  const back = workReturn(context);
  return <Shell actor={actor} section={back ? "work" : "agents"}>
    <header className="workspace-heading"><div><Link href={back?.href ?? departmentBackHref(agent.domainId, "agents", context)} className="text-link">
      ← {back?.label ?? departmentBackLabel(context, `${agent.moduleName} agents`)}</Link>
      <h1>{agent.name}</h1><p>{agent.status === "active" ? "Active" : "Draft"}</p></div></header>
    <AgentWorkspace agent={agent} resources={resources} aiAvailable={aiProviderAvailable()} />
  </Shell>;
}
