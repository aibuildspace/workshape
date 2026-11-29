"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveDomainSettings } from "../../app/actions";
import { FinanceInstall } from "./finance-install";
import { DomainMembers } from "./domain-members";
import { ModulePlacementControls } from "./module-placement-controls";
import { ToolObjectAttachments } from "./tool-object-attachments";
import { WorkspaceDialog } from "./workspace-dialog";
import type { domainSettings } from "@/lib/workflow";
import type { toolObjectCatalog } from "@/lib/resource-links";

const sections = [
  { id: "general", label: "General" },
  { id: "members", label: "Members" },
  { id: "library", label: "Library" },
] as const;

type SettingsData = ReturnType<typeof domainSettings>;
type Department = Omit<SettingsData, "members"> & {
  members: (Omit<SettingsData["members"][number], "email"> & { email: string | null })[];
};
type SettingsSection = (typeof sections)[number]["id"];

export function DepartmentSettingsDialog({ department, library, initialSection, initiallyOpen }: {
  department: Department;
  library: { hasTool: boolean; hasObject: boolean; hasFinance: boolean; attachments: ReturnType<typeof toolObjectCatalog> } | null;
  initialSection: SettingsSection; initiallyOpen: boolean;
}) {
  const [section, setSection] = useState(initialSection);
  return <WorkspaceDialog title="Settings" subtitle={department.name} initiallyOpen={initiallyOpen} className="workspace-dialog-settings"
    controls={department.canManage && <div className="workspace-dialog-filters" role="group" aria-label="Settings sections">
      {sections.map((item) => <button type="button" key={item.id} aria-pressed={section === item.id}
        onClick={(event) => {
          if (item.id === section) return;
          event.currentTarget.closest("dialog")?.querySelector(".workspace-dialog-body")?.scrollTo({ top: 0 });
          setSection(item.id);
        }}>{item.label}</button>)}
    </div>}>
    {department.canManage && <div hidden={section !== "general"}>
      <GeneralSettings department={department} />
    </div>}
    <div hidden={section !== "members"}>
      <DomainMembers domainId={department.id} members={department.members}
        canManage={department.canManage} />
    </div>
    {library && <div hidden={section !== "library"} className="department-library-settings">
      <ModulePlacementControls domainId={department.id} hasTool={library.hasTool} hasObject={library.hasObject} />
      <ToolObjectAttachments domainId={department.id} catalog={library.attachments} />
      {!library.hasFinance && <FinanceInstall domainId={department.id} />}
    </div>}
  </WorkspaceDialog>;
}

function GeneralSettings({ department }: { department: Department }) {
  const router = useRouter();
  const [name, setName] = useState(department.name);
  const [description, setDescription] = useState(department.description);
  const [revision, setRevision] = useState(department.revision);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    startTransition(async () => {
      const result = await saveDomainSettings({ domainId: department.id, revision, name, description });
      if (!result.saved) { setError(result.error); return; }
      setName(result.saved.name);
      setDescription(result.saved.description);
      setRevision(result.saved.revision);
      setNotice("Department settings saved.");
      router.refresh();
    });
  }

  return <form className="department-general-form" onSubmit={save}>
    <label>Department name<input value={name} required minLength={2} maxLength={60} disabled={pending}
      onChange={(event) => { setName(event.target.value); setNotice(""); }} /></label>
    <label>Description <span className="muted">(optional)</span><textarea value={description} maxLength={240}
      rows={3} disabled={pending} onChange={(event) => { setDescription(event.target.value); setNotice(""); }} /></label>
    <button className="button button-primary" type="submit" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
  </form>;
}
