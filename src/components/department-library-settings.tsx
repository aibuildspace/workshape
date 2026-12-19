"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { changeDepartmentTool, changeModulePlacement } from "../../app/actions";
import type { toolObjectCatalog } from "@/lib/resource-links";
import { workspaceTemplates } from "@/lib/workspace-templates";
import { ToolObjectAttachments } from "./tool-object-attachments";
import { ToolManifestSummary } from "./tool-manifest-summary";
import { installationManifest, toolManifest } from "@/lib/tool-manifests";

type Catalog = ReturnType<typeof toolObjectCatalog>;
type Resource = { id: string; name: string; kind: "tool" | "object" };

export function DepartmentLibrarySettings({ domainId, catalog }: { domainId: string; catalog: Catalog }) {
  const router = useRouter();
  const statusId = useId();
  const [removing, setRemoving] = useState<Resource | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const statusRef = useRef<HTMLDivElement>(null);
  const confirmationRef = useRef<HTMLHeadingElement>(null);
  const removeTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (removing) confirmationRef.current?.focus(); }, [removing]);
  useEffect(() => { if (error || notice) statusRef.current?.focus(); }, [error, notice]);
  const toolIds = new Set(catalog.tools.map(({ id }) => id));
  const installed = workspaceTemplates.filter(({ toolIds: ids }) => ids.some((id) => toolIds.has(id)));
  const available = workspaceTemplates.filter(({ id }) => !installed.some((tool) => tool.id === id));
  const hasEmployeeList = catalog.objects.some(({ id }) => id === "employees");

  function change(item: Resource, placed: boolean) {
    setError("");
    setNotice("");
    start(async () => {
      try {
        const result = item.kind === "tool" ?
          await changeDepartmentTool({ domainId, templateId: item.id, installed: placed,
            manifestDigest: installationManifest(item.id)?.digest }) :
          await changeModulePlacement({ domainId, resourceId: item.id, kind: "object", placed });
        if (result.error) { setError(result.error); return; }
        setRemoving(null);
        setNotice(placed ? `${item.name} added.` : `${item.name} removed from this department.`);
        router.refresh();
      } catch { setError("The department library could not be updated. Try again."); }
    });
  }

  function confirm(item: Resource, trigger: HTMLButtonElement) {
    removeTrigger.current = trigger;
    setError("");
    setNotice("");
    setRemoving(item);
  }

  return <div className="department-library-page stack">
    {(error || notice) && <div ref={statusRef} tabIndex={-1} className={error ? "notice error" : "notice success"} role={error ? "alert" : "status"}>
      {error || notice}
    </div>}
    {removing && <section className="panel content-panel department-tool-confirm" aria-labelledby={`${statusId}-confirm`}>
      <h2 id={`${statusId}-confirm`} ref={confirmationRef} tabIndex={-1}>Remove {removing.name}?</h2>
      <p>{removing.kind === "tool" ?
        "The tool will leave the department’s library. Assignments that rely on it will pause. Adding the tool again restores access to its records." :
        "The object will leave this department’s library. Its records are kept."}</p>
      <div className="button-group">
        <button className="button button-secondary" type="button" disabled={pending} onClick={() => {
          setRemoving(null); setError(""); removeTrigger.current?.focus();
        }}>Cancel</button>
        <button className="button button-danger" type="button" disabled={pending} onClick={() => change(removing, false)}>
          {pending ? "Removing…" : "Remove from department"}</button>
      </div>
    </section>}
    <section className="panel content-panel" aria-labelledby="installed-department-tools">
      <h2 id="installed-department-tools">Installed tools</h2>
      {installed.length === 0 ? <p className="muted">This department has no tools yet.</p> :
        <ul className="department-settings-list">{installed.map((template) => {
          const item = { id: template.id, name: template.title, kind: "tool" } as const;
          const partial = template.toolIds.some((id) => !toolIds.has(id));
          return <li key={template.id} id={`tool-${template.id}`}>
            <div><strong>{template.title}</strong><small>{template.description}</small>
              {partial && <small>Missing tools · {template.toolIds.filter(id => !toolIds.has(id))
                .map(id => toolManifest(id)?.name ?? id).join(", ")}</small>}
              {template.id === "finance-suite" && toolIds.has("finance-reports") && toolIds.has("finance-actuals") &&
                <Link className="text-link" href={`/finance/${domainId}?view=reports&report=ledger`}>Open general ledger</Link>}
              <ToolManifestSummary toolId={template.id} /></div>
            <div className="button-group">
              {partial && <button className="button button-secondary" type="button" disabled={pending}
                onClick={() => change(item, true)}>Add missing tools</button>}
              <button className="button button-secondary" type="button" disabled={pending}
                onClick={(event) => confirm(item, event.currentTarget)} aria-label={`Remove ${template.title}`}>Remove</button>
            </div>
          </li>;
        })}</ul>}
    </section>
    {available.length > 0 && <section className="panel content-panel" aria-labelledby="available-department-tools">
      <h2 id="available-department-tools">Available tools</h2>
      <ul className="department-settings-list">{available.map((template) => <li key={template.id}>
        <div><strong>{template.title}</strong><small>{template.description}</small><small>Objects included · {template.objectNames}</small>
          <ToolManifestSummary toolId={template.id} /></div>
        <button className="button button-secondary" type="button" disabled={pending} aria-label={`Add ${template.title}`}
          onClick={() => change({ id: template.id, name: template.title, kind: "tool" }, true)}>Add</button>
      </li>)}</ul>
    </section>}
    <section className="panel content-panel" aria-labelledby="department-objects-settings">
      <h2 id="department-objects-settings">Objects</h2>
      {catalog.objects.length === 0 && <p className="muted">Adding a tool also places its required objects here.</p>}
      <ul className="department-settings-list">{catalog.objects.map((object) => <li key={object.id}>
        <div><strong>{object.name}</strong></div>
        <button className="button button-secondary" type="button" disabled={pending}
          aria-label={`Remove ${object.name}`} onClick={(event) => confirm({ ...object, kind: "object" }, event.currentTarget)}>Remove</button>
      </li>)}
      {!hasEmployeeList && <li><div><strong>Employee list</strong><small>Make the shared directory available from this department.</small></div>
        <button className="button button-secondary" type="button" disabled={pending} aria-label="Add Employee list"
          onClick={() => change({ id: "employees", name: "Employee list", kind: "object" }, true)}>Add</button>
      </li>}</ul>
    </section>
    {catalog.tools.length > 0 && <div className="panel content-panel"><ToolObjectAttachments domainId={domainId} catalog={catalog} /></div>}
  </div>;
}
