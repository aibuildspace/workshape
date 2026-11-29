"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeAgentResourceAttachment } from "../../app/actions";
import type { agentResourceCatalog } from "@/lib/resource-links";

type Catalog = ReturnType<typeof agentResourceCatalog>;

export function AgentResourceAttachments({ agentId, canManage, catalog }: {
  agentId: string; canManage: boolean; catalog: Catalog;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<"object" | "tool">("object");
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const available = kind === "object" ? catalog.availableObjects.filter((item) =>
    !catalog.objects.some((linked) => linked.id === item.id)) : catalog.availableTools.filter((item) =>
    !catalog.tools.some((linked) => linked.id === item.id));
  function change(resourceId: string, resourceKind: "object" | "tool", attached: boolean) {
    setError("");
    start(async () => {
      const result = await changeAgentResourceAttachment({ agentId, kind: resourceKind, resourceId, attached });
      if (result.error) { setError(result.error); return; }
      setChoice(""); router.refresh();
    });
  }
  return <details className="panel content-panel agent-resource-attachments">
    <summary id="agent-resources-heading">Objects and tools applied to this agent <span>{catalog.objects.length} {catalog.objects.length === 1 ? "object" : "objects"} · {catalog.tools.length} {catalog.tools.length === 1 ? "tool" : "tools"}</span></summary>
    <p className="muted">The agent template uses its required input and output objects. Attachments do not grant record access. If you apply Organisation chart, new proposals will check named owners against the Employee list for human review. Other tools remain references until this agent supports their operation.</p>
    <div className="agent-resource-columns"><div><h3>Objects</h3><ul className="module-resource-list">
      {catalog.objects.map((item) => <li key={item.id}><strong>{item.name}</strong><small>{item.role === "reference" ? "Reference" : item.role === "input" ? "Required input" : "Required output"}</small>
        {canManage && !item.required && <button type="button" className="button button-text" disabled={pending}
          onClick={() => change(item.id, "object", false)}>Detach</button>}</li>)}
    </ul></div><div><h3>Tools</h3>{catalog.tools.length ? <ul className="module-resource-list">
      {catalog.tools.map((item) => <li key={item.id}><strong>{item.name}</strong><small>{item.id === "organisation-chart" ? "Checks named owners in new proposals" : "Available in this department"}</small>
        {canManage && <button type="button" className="button button-text" disabled={pending}
          onClick={() => change(item.id, "tool", false)}>Detach</button>}</li>)}
      </ul> : <p className="muted">No tools applied.</p>}</div></div>
    {canManage && <div className="resource-attachment-add"><label>Resource type<select value={kind} onChange={(event) => {
      setKind(event.target.value as "object" | "tool"); setChoice("");
    }}><option value="object">Object</option><option value="tool">Tool</option></select></label>
      {available.length > 0 && <><label>Choose {kind}<select value={choice} onChange={(event) => setChoice(event.target.value)}>
        <option value="">Choose {kind === "object" ? "an object" : "a tool"}</option>{available.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label><button type="button" className="button button-secondary" disabled={!choice || pending}
        onClick={() => change(choice, kind, true)}>{pending ? "Applying…" : `Apply ${kind}`}</button></>}
      {available.length === 0 && <p className="muted">{kind === "object" ? "All department objects are already applied. Add another object to the department to use it here." : "No more department tools are available to apply. Add a tool to the department to use it here."}</p>}</div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </details>;
}
