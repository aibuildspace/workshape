"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeToolObjectAttachment } from "../../app/actions";
import type { toolObjectCatalog } from "@/lib/resource-links";

type Catalog = ReturnType<typeof toolObjectCatalog>;

function ToolRow({ domainId, tool, objects }: {
  domainId: string; tool: Catalog["tools"][number]; objects: Catalog["objects"];
}) {
  const router = useRouter();
  const [choice, setChoice] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const available = objects.filter((object) => !tool.objects.some((linked) => linked.id === object.id));
  function change(objectId: string, attached: boolean) {
    setError("");
    start(async () => {
      const result = await changeToolObjectAttachment({ domainId, toolId: tool.id, objectId, attached });
      if (result.error) { setError(result.error); return; }
      setChoice(""); router.refresh();
    });
  }
  return <details className="resource-attachment-row"><summary><strong>{tool.name}</strong><span>{tool.objects.length} linked {tool.objects.length === 1 ? "object" : "objects"}</span></summary>
    <ul>{tool.objects.map((object) => <li key={object.id}><span>{object.name}{object.required && <small>Required by tool</small>}</span>
      {!object.required && <button type="button" className="button button-text" disabled={pending}
        onClick={() => change(object.id, false)}>Detach</button>}</li>)}</ul>
    {available.length > 0 && <div className="resource-attachment-add"><label>Attach an object
      <select value={choice} onChange={(event) => setChoice(event.target.value)}><option value="">Choose an object</option>
        {available.map((object) => <option key={object.id} value={object.id}>{object.name}</option>)}</select></label>
      <button className="button button-secondary" type="button" disabled={!choice || pending}
        onClick={() => change(choice, true)}>{pending ? "Saving…" : "Attach object"}</button></div>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </details>;
}

export function ToolObjectAttachments({ domainId, catalog }: { domainId: string; catalog: Catalog }) {
  if (!catalog.tools.length) return null;
  return <section className="resource-attachments" aria-labelledby="tool-object-links-heading">
    <h2 id="tool-object-links-heading">Objects attached to tools</h2>
    <p className="muted">Attach a placed object as a reference for a tool. The tool’s required objects stay linked; an extra link does not change what its code can read or do.</p>
    {catalog.tools.map((tool) => <ToolRow key={tool.id} domainId={domainId} tool={tool} objects={catalog.objects} />)}
  </section>;
}
