"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { agentTemplates } from "@/lib/agent-templates";
import { workspaceTemplates } from "@/lib/workspace-templates";
import { AppTemplateInstaller, type AppTemplateInstallation } from "./app-template-installer";
import { SetupWizard } from "./setup-wizard";
import { WorkspaceDialog } from "./workspace-dialog";

type Category = "apps" | "library" | "agents";
type Department = { id: string; name: string };

const categories = [
  { id: "apps", label: "Request forms" },
  { id: "library", label: "Tools" },
  { id: "agents", label: "Agents" },
] as const;

export function TemplateDialog({ departments, department, installations, canInstall, aiAvailable,
  initialCategory, initiallyOpen = false, triggerLabel, returnToAgent = false }: {
  departments: Department[]; department?: Department; installations: AppTemplateInstallation[];
  canInstall: boolean; aiAvailable: boolean; initialCategory: Category; initiallyOpen?: boolean; triggerLabel?: string;
  returnToAgent?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [category, setCategory] = useState(initialCategory);
  const [review, setReview] = useState<string | null>(null);
  const canCreateDepartment = canInstall && !department;
  const canSetUp = Boolean(department) || canCreateDepartment || departments.length > 0;

  return <WorkspaceDialog title="Templates" subtitle={department?.name} triggerLabel={triggerLabel} initiallyOpen={initiallyOpen} dialogRef={dialog}
    controls={<div className="workspace-dialog-filters" role="group" aria-label="Template category">
      {categories.map((item) => <button type="button" key={item.id} aria-pressed={category === item.id}
        onClick={() => setCategory(item.id)}>{item.label}</button>)}
    </div>}>
    {returnToAgent && department && <Link className="text-link agent-template-return"
      href={`/modules/${department.id}?view=agents&build=open`} onNavigate={() => dialog.current?.close()}>
      ← Return to agent setup</Link>}
    <section hidden={category !== "apps"} aria-label="Request form templates">
      <AppTemplateInstaller departments={departments} installations={installations}
        department={department} canInstall={canInstall} />
    </section>
    <section hidden={category !== "library"} aria-label="Tool templates">
      {review === null ? <>
        {canSetUp && aiAvailable && <button className="button button-secondary" type="button"
          onClick={() => setReview("ai")}>Plan with AI</button>}
        <ul className="template-list module-resource-list">{workspaceTemplates.map((template) => <li key={template.id} className="template-row">
          <div><strong>{template.title}</strong><small>{template.description}</small>
            <small>Linked objects · {template.objectNames}</small></div>
          {canSetUp && <button className="button button-secondary" type="button" aria-label={`Review ${template.title}`}
            onClick={() => setReview(template.id)}>Review</button>}
        </li>)}</ul>
        {!canSetUp && <p className="notice">A department admin or HR function owner must approve library setup.</p>}
      </> : <>
        <button className="button button-text" type="button" autoFocus onClick={() => setReview(null)}>← Tool templates</button>
        <SetupWizard key={review} modules={departments} canCreateModule={canCreateDepartment} department={department}
          aiAvailable={review === "ai"} initialTemplateId={review === "ai" ? undefined : review}
          returnHref={returnToAgent && department ? `/modules/${department.id}?view=agents&build=open` : undefined}
          onApplied={() => { setReview(null); dialog.current?.close(); }} />
      </>}
    </section>
    <section hidden={category !== "agents"} aria-label="Agent templates">
      <ul className="template-list module-resource-list">{agentTemplates.map((template) => <li key={template.id} className="template-row">
        <div><strong>{template.title}</strong><small>{template.description}</small>
          <small>{template.inputObjectName} → {template.outputObjectName}</small></div>
        {department ? <Link className="button button-secondary" href={`/modules/${department.id}?view=agents&build=open`}
          onNavigate={() => dialog.current?.close()}>Build agent</Link> :
          <Link className="button button-secondary" href="/modules">Choose a department</Link>}
      </li>)}</ul>
    </section>
  </WorkspaceDialog>;
}
