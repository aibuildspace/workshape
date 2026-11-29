"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeAppTemplateInstallation } from "../../app/actions";
import { processTemplates } from "@/lib/process-templates";

type Department = { id: string; name: string };
export type AppTemplateInstallation = { id: string; templateId: string; domainId: string; version: number | null;
  revision: number; uninstalledAt: string | null };

export function AppTemplateInstaller({ departments, installations, department, canInstall }: {
  departments: Department[]; installations: AppTemplateInstallation[]; department?: Department; canInstall: boolean;
}) {
  const router = useRouter();
  const [domainId, setDomainId] = useState(department?.id || departments[0]?.id || "");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, start] = useTransition();
  const selectedDepartment = department ?? departments.find((item) => item.id === domainId);
  function change(templateId: string, installed: boolean, current?: AppTemplateInstallation) {
    if (!domainId) return;
    setError(""); setNotice(""); setBusyId(templateId);
    start(async () => {
      const result = await changeAppTemplateInstallation({ templateId, domainId, installed,
        processId: current?.id || null, expectedRevision: current?.revision || null });
      if (result.error) { setError(result.error); setBusyId(""); return; }
      setNotice(installed ? result.saved!.version === null ?
        "Draft installed. Open it to review and publish." : "App restored for new requests." :
        "App uninstalled. Existing cases and history remain available.");
      setBusyId(""); router.refresh();
    });
  }
  return <div className="app-template-installer">
    <p className="muted">Install a draft for the HR function owner to review and publish.</p>
    {canInstall && !department && departments.length > 0 && <label className="app-template-department">Department<select value={domainId} disabled={pending}
      onChange={(event) => { setDomainId(event.target.value); setError(""); setNotice(""); }}>
      {departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    <ul className="template-list module-resource-list">{processTemplates.map((template) => {
      const matches = installations.filter((item) => item.templateId === template.id && item.domainId === domainId);
      const active = matches.find((item) => !item.uninstalledAt);
      const retired = matches.find((item) => item.uninstalledAt);
      return <li key={template.id} className="template-row"><div><strong>{template.title}</strong>
        <small>{template.description}</small><small>{template.route}</small>
        {canInstall && domainId && <small>{active ? active.version === null ? "Installed draft · awaiting publication" :
          `Installed · published version ${active.version}` : retired ? "Uninstalled · can be restored" :
            `Not installed in ${selectedDepartment?.name || "this department"}`}</small>}
        {active && <p className="field-hint">{active.version === null ?
          "The draft needs HR review before requests open." : "Uninstalling stops new requests; existing cases continue."}</p>}</div>
        {canInstall && domainId && <div className="button-group">
          {active && <Link className="button button-secondary" href={active.version === null ?
            `/processes/${active.id}/edit` : `/processes/${active.id}/request`}>
            {active.version === null ? "Edit draft" : "Open app"}</Link>}
          <button type="button" className={active ? "button button-secondary" : "button button-primary"}
            disabled={pending} onClick={() => change(template.id, !active, active || retired)}>
            {pending && busyId === template.id ? "Saving…" : active ? "Uninstall" : retired ? "Reinstall" : "Install"}</button>
        </div>}
      </li>;
    })}</ul>
    {!canInstall && <p className="notice">The HR function owner installs and publishes app templates.</p>}
    {canInstall && !selectedDepartment && <p className="notice">Create a department before installing an app template.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
  </div>;
}
