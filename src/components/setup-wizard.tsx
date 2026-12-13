"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveTemplateSetup } from "../../app/actions";
import { workspaceTemplates } from "@/lib/workspace-templates";
import { installationManifest } from "@/lib/tool-manifests";
import { ToolManifestSummary } from "./tool-manifest-summary";

type Module = { id: string; name: string };
type Suggestion = { match: boolean; proposalId?: string; templateId?: string;
  suggestedDomainId?: string | null; suggestedDomainName?: string | null;
  reason: string; question: string };

export function SetupWizard({ modules, canCreateModule, aiAvailable, department, initialTemplateId, returnHref, onApplied }: {
  modules: Module[]; canCreateModule: boolean; aiAvailable: boolean; department?: Module;
  initialTemplateId?: string; returnHref?: string; onApplied?: () => void;
}) {
  const router = useRouter();
  const [templateId, setTemplateId] = useState(initialTemplateId ?? workspaceTemplates[0].id);
  const [description, setDescription] = useState("");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [domainChoice, setDomainChoice] = useState(department?.id || modules[0]?.id || "new");
  const [newDomainName, setNewDomainName] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const [suggesting, setSuggesting] = useState(false);
  const chosenModule = department ?? modules.find((module) => module.id === domainChoice);
  const chosenTemplate = workspaceTemplates.find((template) => template.id === templateId) || workspaceTemplates[0];
  const validModule = domainChoice === "new" ? canCreateModule && newDomainName.trim().length >= 2 : Boolean(chosenModule);

  async function suggest() {
    setError(""); setSuggestion(null); setSuggesting(true);
    try {
      const response = await fetch("/api/setup-suggest", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description }) });
      const result = await response.json() as Suggestion & { error?: string };
      if (!response.ok || result.error) { setError(result.error || "Could not suggest a setup."); return; }
      setSuggestion(result);
      if (result.match && result.templateId) {
        setTemplateId(result.templateId);
        if (result.suggestedDomainId && modules.some((module) => module.id === result.suggestedDomainId))
          setDomainChoice(result.suggestedDomainId);
        else if (canCreateModule) { setDomainChoice("new"); setNewDomainName(result.suggestedDomainName || ""); }
      }
    } catch { setError("Could not suggest a setup. Your description is still here; you can continue manually."); }
    finally { setSuggesting(false); }
  }

  function approve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validModule) return;
    setError("");
    startTransition(async () => {
      const result = await approveTemplateSetup({ templateId, domainId: domainChoice === "new" ? null : domainChoice,
        newDomainName: domainChoice === "new" ? newDomainName : "",
        manifestDigest: installationManifest(templateId)?.digest,
        proposalId: suggestion?.match && suggestion.templateId === templateId ? suggestion.proposalId ?? null : null });
      if (result.error) { setError(result.error); return; }
      onApplied?.();
      router.push(returnHref ?? `/modules/${result.applied!.domainId}?view=library`);
      router.refresh();
    });
  }

  return <div className="setup-wizard">
    {aiAvailable && <section aria-labelledby="ai-setup-heading"><h3 id="ai-setup-heading">Plan with AI</h3>
      <p className="muted">Describe the tool you want. AI can suggest a supported template and ask where it belongs; it cannot apply changes.</p>
      <label>What do you want to set up?<textarea value={description} minLength={12} maxLength={3000}
        onChange={(event) => setDescription(event.target.value)} placeholder="e.g. An organisation chart in our People department" /></label>
      <button className="button button-secondary" type="button" disabled={!aiAvailable || suggesting || description.trim().length < 12}
        onClick={suggest}>{suggesting ? "Thinking…" : "Ask AI to suggest setup"}</button>
      {suggestion && <div className="setup-suggestion" role="status"><strong>{suggestion.match ? "AI suggestion for review" : "AI needs more detail"}</strong>
        <p>{suggestion.reason}</p><p>{suggestion.question}</p></div>}
    </section>}
    <form onSubmit={approve} aria-labelledby="approve-setup-heading"><h3 id="approve-setup-heading">{initialTemplateId ? chosenTemplate.title : "Review and approve"}</h3>
      {!initialTemplateId && <label>Template<select value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
        {workspaceTemplates.map((template) => <option key={template.id} value={template.id}>{template.title}</option>)}
      </select></label>}
      {!department && <label>Department<select value={domainChoice} onChange={(event) => setDomainChoice(event.target.value)}>
        {modules.map((module) => <option key={module.id} value={module.id}>{module.name}</option>)}
        {canCreateModule && <option value="new">Create a new department</option>}
      </select></label>}
      {domainChoice === "new" && canCreateModule && <label>New department name<input required minLength={2} maxLength={60}
        value={newDomainName} onChange={(event) => setNewDomainName(event.target.value)} placeholder="e.g. People" /></label>}
      <div className="setup-outcome"><strong>On approval</strong><p>{domainChoice === "new" ?
        `Workshape will create the ${newDomainName.trim() || "named"} department and add ${chosenTemplate.toolNames} with ${chosenTemplate.objectNames}.` :
        `Workshape will add ${chosenTemplate.toolNames} with ${chosenTemplate.objectNames} to ${chosenModule?.name || "the selected department"}.`}</p>
        {chosenTemplate.id === "employee-lifecycle" && <p>HR coordinators manage plans. Department members can open their assigned tasks.</p>}
        <p>Record access follows each tool’s permissions.</p></div>
      <ToolManifestSummary toolId={chosenTemplate.id} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit" disabled={pending || !validModule}>
        {pending ? "Applying…" : "Approve and add to department"}</button>
    </form>
  </div>;
}
