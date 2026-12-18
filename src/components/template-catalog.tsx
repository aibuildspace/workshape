"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Sparkles } from "lucide-react";
import { agentTemplates } from "@/lib/agent-templates";
import { workspaceTemplates } from "@/lib/workspace-templates";
import { AppTemplateInstaller, type AppTemplateInstallation } from "./app-template-installer";
import { SetupWizard } from "./setup-wizard";

const categories = [
  { id: "apps", label: "Request forms" },
  { id: "library", label: "Tools" },
  { id: "agents", label: "Agents" },
] as const;
type Category = (typeof categories)[number]["id"];

export function TemplateCatalog({ departments, installations, canInstall, aiAvailable, initialCategory }: {
  departments: { id: string; name: string }[]; installations: AppTemplateInstallation[];
  canInstall: boolean; aiAvailable: boolean; initialCategory: Category;
}) {
  const [category, setCategory] = useState(initialCategory);
  const [review, setReview] = useState<string | null>(null);
  const lastTrigger = useRef<HTMLButtonElement | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const canSetUp = canInstall || departments.length > 0;
  function showReview(id: string, trigger: HTMLButtonElement) {
    lastTrigger.current = trigger;
    setReview(id);
    requestAnimationFrame(() => back.current?.focus());
  }

  return <div className="template-catalog">
    <div className="template-categories">
      <div className="workspace-dialog-filters" role="group" aria-label="Template category">
        {categories.map((item) => <button type="button" key={item.id} aria-pressed={category === item.id}
          onClick={() => setCategory(item.id)}>{item.label}</button>)}
      </div>
      {canSetUp && aiAvailable && category === "library" &&
        <button hidden={!!review} className="button button-secondary" type="button" onClick={(event) => showReview("ai", event.currentTarget)}>
          <Sparkles size={15} /> Plan with AI</button>}
    </div>
    <section hidden={category !== "apps"} aria-label="Request form templates">
      <AppTemplateInstaller departments={departments} installations={installations} canInstall={canInstall} />
    </section>
    <section hidden={category !== "library"} aria-label="Tool templates">
      {!canSetUp && <p className="notice">A department admin or HR function owner can add tools to a department.</p>}
      <ul hidden={!!review} className="template-list module-resource-list">{workspaceTemplates.map((template) =>
        <li key={template.id} className="template-row">
          <div><strong>{template.title}</strong><small>{template.description}</small>
            <small>Linked objects · {template.objectNames}</small></div>
          {canSetUp && <button className="button button-secondary" type="button" aria-label={`Review ${template.title}`}
            onClick={(event) => showReview(template.id, event.currentTarget)}>Review <ChevronRight size={14} /></button>}
        </li>)}</ul>
      {review && <div className="panel template-review">
        <button className="button button-text" type="button" ref={back} onClick={() => {
          setReview(null);
          requestAnimationFrame(() => lastTrigger.current?.focus());
        }}><ArrowLeft size={15} /> Tool templates</button>
        <SetupWizard key={review} modules={departments} canCreateModule={canInstall}
          aiAvailable={review === "ai"} initialTemplateId={review === "ai" ? undefined : review} />
      </div>}
    </section>
    <section hidden={category !== "agents"} aria-label="Agent templates">
      <ul className="template-list module-resource-list">{agentTemplates.map((template) =>
        <li key={template.id} className="template-row">
          <div><strong>{template.title}</strong><small>{template.description}</small>
            <small>{template.inputObjectName} → {template.outputObjectName}</small></div>
          <Link className="button button-secondary" href="/modules">Choose a department</Link>
        </li>)}</ul>
    </section>
  </div>;
}
