"use client";

import { useLayoutEffect, useRef, useState, useTransition, type DragEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { departmentSettingsHref } from "@/lib/department-navigation";
import { addAppDomain, setAppDomain } from "../../app/actions";
import { FirstPaint } from "./first-paint";
import { WorkspaceDialog } from "./workspace-dialog";

type Domain = { id: string; name: string };
const appDragType = "application/x-workshape-app-id";

export function AppDragHandle({ processId, name }: { processId: string; name: string }) {
  return <button type="button" className="app-drag-handle" draggable
    aria-label={`Move ${name} to a department. Drag this handle or press Enter to choose from the Department menu.`}
    title="Drag to another department, or press Enter to use the Department menu"
    onClick={() => document.getElementById(`domain-${processId}`)?.focus()}
    onDragStart={(event) => {
      event.dataTransfer.setData(appDragType, processId);
      event.dataTransfer.effectAllowed = "move";
    }}>
    <span aria-hidden="true">⠿</span>
  </button>;
}

export function DomainGroup({ id, name, count, canManage, revealMatches = false, children }: {
  id: string; name: string; count: number; canManage?: boolean; revealMatches?: boolean; children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(count > 0);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const storageKey = `workshape-domain-open:${id || "unassigned"}`;
  const contentId = `domain-content-${id || "unassigned"}`;

  useLayoutEffect(() => {
    if (revealMatches) return;
    try {
      const preference = localStorage.getItem(storageKey);
      if (preference === "open" || preference === "closed") setOpen(preference === "open");
    }
    catch { /* Keep the default when storage is unavailable. */ }
  }, [storageKey, revealMatches]);

  function toggle() {
    setOpen((current) => {
      try { if (!revealMatches) localStorage.setItem(storageKey, current ? "closed" : "open"); }
      catch { /* The control still works for this visit. */ }
      return !current;
    });
  }

  function acceptDrag(event: DragEvent<HTMLElement>) {
    if (!Array.from(event.dataTransfer.types).includes(appDragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setOver(true);
  }

  function drop(event: DragEvent<HTMLElement>) {
    const processId = event.dataTransfer.getData(appDragType);
    if (!processId) return;
    event.preventDefault();
    setOver(false);
    setOpen(true);
    setError("");
    try { if (!revealMatches) localStorage.setItem(storageKey, "open"); } catch { /* Keep this visit's state. */ }
    startTransition(async () => {
      const result = await setAppDomain(processId, id || null);
      if (result.error) { setError(result.error); return; }
      router.refresh();
    });
  }

  return <section className={`app-domain-group${over ? " is-drop-target" : ""}${pending ? " is-moving" : ""}`}
    onDragOver={acceptDrag} onDragLeave={(event) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false);
    }} onDrop={drop}>
    <button type="button" className="app-domain-group-heading" onClick={toggle} suppressHydrationWarning aria-expanded={open} aria-controls={contentId}
      title={`${open ? "Collapse" : "Expand"} ${name}`}>
      <span className="app-domain-chevron" aria-hidden="true">⌄</span>
      <span className="app-domain-name">{name}</span>
      <span className="app-domain-count">{count} {count === 1 ? "form" : "forms"}</span>
      <span className="app-domain-drop-hint">Drop form here</span>
    </button>
    {id && <Link className="app-domain-settings-link" href={`/modules/${id}`} aria-label={`Open department: ${name}`}>Open department</Link>}
    {id && canManage && <Link className="app-domain-settings-link" href={departmentSettingsHref(id)}
      aria-label={`Settings for ${name}`}>Settings</Link>}
    {error && <p className="form-error app-domain-drop-error" role="alert">{error}</p>}
    <div id={contentId} hidden={!open} suppressHydrationWarning>
      {!revealMatches && <FirstPaint layout="group" storageKey={storageKey} />}
      {children}
    </div>
  </section>;
}

export function AddDomain() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await addAppDomain(name);
      if (result.error) { setError(result.error); return; }
      dialog.current?.close();
      router.push(`/modules/${result.domain!.id}`);
    });
  }

  return <WorkspaceDialog title="Add department" primaryTrigger dialogRef={dialog}>
    <form onSubmit={submit} className="department-general-form">
      <label>Department name<input required minLength={2} maxLength={60} value={name}
        onChange={(event) => setName(event.target.value)} placeholder="e.g. People operations" /></label>
      <div className="button-group">
        <button className="button button-primary" type="submit" disabled={pending}>{pending ? "Adding…" : "Add"}</button>
        <button className="button button-secondary" type="button" onClick={() => dialog.current?.close()}>Cancel</button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  </WorkspaceDialog>;
}

export function AppDomainSelect({ processId, domainId, domains }: {
  processId: string; domainId: string | null; domains: Domain[];
}) {
  const router = useRouter();
  const [selected, setSelected] = useState(domainId ?? "");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function change(next: string) {
    const previous = selected;
    setSelected(next);
    setError("");
    startTransition(async () => {
      const result = await setAppDomain(processId, next || null);
      if (result.error) { setSelected(previous); setError(result.error); return; }
      router.refresh();
    });
  }

  return <div className="app-domain-field">
    <label htmlFor={`domain-${processId}`}>Department</label>
    <select id={`domain-${processId}`} value={selected} disabled={pending} onChange={(event) => change(event.target.value)}>
      <option value="">Unassigned</option>
      {domains.map((domain) => <option key={domain.id} value={domain.id}>{domain.name}</option>)}
    </select>
    {error && <span role="alert" className="form-error">{error}</span>}
  </div>;
}
