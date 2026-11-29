"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeModulePlacement } from "../../app/actions";

export function ModulePlacementControls({ domainId, hasTool, hasObject }: {
  domainId: string; hasTool: boolean; hasObject: boolean;
}) {
  const router = useRouter();
  const [tool, setTool] = useState(hasTool);
  const [object, setObject] = useState(hasObject);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  useEffect(() => { setTool(hasTool); setObject(hasObject); }, [hasTool, hasObject]);

  function change(kind: "tool" | "object", placed: boolean) {
    setError("");
    startTransition(async () => {
      const result = await changeModulePlacement({ domainId, kind, resourceId: kind === "tool" ? "organisation-chart" : "employees", placed });
      if (result.error) { setError(result.error); return; }
      if (kind === "tool") { setTool(placed); if (placed) setObject(true); }
      else setObject(placed);
      router.refresh();
    });
  }

  return <section className="module-manage" aria-labelledby="module-manage-heading">
    <h2 id="module-manage-heading">Manage tools and objects</h2>
    <p className="muted">Adding the chart also places its attached Employee list in this department. The same object can appear in other departments. Placement does not change employee record access.</p>
    <label><input type="checkbox" checked={tool} disabled={pending} onChange={(event) => change("tool", event.target.checked)} /> Organisation chart tool</label>
    <label><input type="checkbox" checked={object} disabled={pending || tool} onChange={(event) => change("object", event.target.checked)} /> Employee list object</label>
    {tool && <p className="field-hint">Remove the chart before removing its attached object from this department.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
