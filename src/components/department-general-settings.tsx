"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveDomainSettings } from "../../app/actions";
import { departmentRenameDraftKey, type DepartmentRenameDraft } from "@/lib/department-navigation";

type Department = { id: string; name: string; description: string; revision: number };

export function DepartmentGeneralSettings({ department, actorId, renameRequested }: { department: Department; actorId: string; renameRequested: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(department.name);
  const [description, setDescription] = useState(department.description);
  const [saved, setSaved] = useState({ name: department.name, description: department.description, revision: department.revision });
  const [latest, setLatest] = useState<typeof saved | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!renameRequested) return;
    try {
      const key = departmentRenameDraftKey(actorId, department.id);
      const draft = JSON.parse(sessionStorage.getItem(key) ?? "null") as DepartmentRenameDraft | null;
      sessionStorage.removeItem(key);
      if (!draft || draft.domainId !== department.id || typeof draft.name !== "string") return;
      if (draft.currentName !== department.name) {
        setNotice("The department name changed since this suggestion. Review the current name before editing it.");
        return;
      }
      const proposedName = draft.name.trim();
      if (proposedName.length >= 2 && proposedName.length <= 60) {
        setName(proposedName);
        setNotice("Review the proposed department name before saving.");
      }
    } catch { /* The department settings can still be edited manually. */ }
  }, [actorId, department.id, department.name, renameRequested]);

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    startTransition(async () => {
      const result = await saveDomainSettings({ domainId: department.id, revision: saved.revision, name, description });
      if (!result.saved) {
        setLatest(result.latest ?? null);
        setError(result.error);
        return;
      }
      setName(result.saved.name);
      setDescription(result.saved.description);
      setSaved(result.saved);
      setNotice("Department settings saved.");
      router.refresh();
    });
  }

  function reconcile(keepEdits: boolean) {
    if (!latest) return;
    if (!keepEdits || name === saved.name) setName(latest.name);
    if (!keepEdits || description === saved.description) setDescription(latest.description);
    setSaved(latest);
    setLatest(null);
    setError("");
    setNotice(keepEdits ? "Review your edits against the latest settings before saving." : "Latest settings loaded.");
    router.refresh();
  }

  return <form className="department-general-form" onSubmit={save}>
    <label>Department name<input value={name} required minLength={2} maxLength={60} disabled={pending}
      onChange={(event) => { setName(event.target.value); setNotice(""); }} /></label>
    <label>Description <span className="muted">(optional)</span><textarea value={description} maxLength={240}
      rows={3} disabled={pending} onChange={(event) => { setDescription(event.target.value); setNotice(""); }} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    {latest && <div className="department-settings-conflict">
      <dl>
        <div><dt>Saved department name</dt><dd>{latest.name}</dd></div>
        <div><dt>Saved description</dt><dd>{latest.description || "No description"}</dd></div>
      </dl>
      <div className="button-group">
        <button className="button button-secondary" type="button" onClick={() => reconcile(true)}>Keep my edits</button>
        <button className="button button-text" type="button" onClick={() => reconcile(false)}>Use saved settings</button>
      </div>
    </div>}
    <button className="button button-primary" type="submit" disabled={pending || Boolean(latest)}>{pending ? "Saving…" : "Save changes"}</button>
    {notice && <p className="notice" role="status">{notice}</p>}
  </form>;
}
