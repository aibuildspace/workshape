"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createContractAgent } from "../../app/actions";
import { agentSkill } from "@/lib/agent-skills";
import { agentTemplates } from "@/lib/agent-templates";
import { departmentSettingsHref } from "@/lib/department-navigation";
import { documentTools } from "@/lib/document-tools";
import type { toolObjectCatalog } from "@/lib/resource-links";
import { WorkspaceDialog } from "./workspace-dialog";

type Department = { id: string; name: string };
type Resources = ReturnType<typeof toolObjectCatalog>;
type SourceTool = "document" | "spreadsheet";
type Draft = { name: string; instructions: string; templateId: string; sourceTools: SourceTool[];
  objectIds: string[]; toolIds: string[] };
const emptyDraft: Draft = { name: "", instructions: "", templateId: "", sourceTools: [], objectIds: [], toolIds: [] };
function toggle<T>(values: T[], value: T) { return values.includes(value) ? values.filter((item) => item !== value) : [...values, value]; }

export function AgentBuilderDialog({ department, resources, initiallyOpen, aiAvailable }: {
  department: Department; resources: Resources; initiallyOpen: boolean; aiAvailable: boolean;
}) {
  const [legacyLink, setLegacyLink] = useState(false);
  useEffect(() => {
    function readHash() { setLegacyLink(window.location.hash === "#build-agent"); }
    readHash(); window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);
  return <WorkspaceDialog title="New agent" subtitle={department.name} primaryTrigger initiallyOpen={initiallyOpen || legacyLink}
    className="workspace-dialog-agent"><AgentBuilder department={department} resources={resources} aiAvailable={aiAvailable} /></WorkspaceDialog>;
}

function AgentBuilder({ department, resources, aiAvailable }: { department: Department; resources: Resources; aiAvailable: boolean }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [error, setError] = useState("");
  const [aiDescription, setAiDescription] = useState("");
  const [aiNotice, setAiNotice] = useState("");
  const [aiPending, setAiPending] = useState(false);
  const [pending, start] = useTransition();
  const template = agentTemplates.find((item) => item.id === draft.templateId);
  const skill = template && agentSkill(template.skillId);
  const storageKey = `workshape-agent-draft:${department.id}`;
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Draft;
        if (parsed && typeof parsed.name === "string" && Array.isArray(parsed.sourceTools)) setDraft(parsed);
      }
    } catch { /* Ignore a malformed local draft. */ }
  }, [storageKey]);
  function update(change: Partial<Draft>) { setDraft((current) => ({ ...current, ...change })); }
  async function suggest() {
    if (aiDescription.trim().length < 12 || aiPending) return;
    setAiPending(true); setError(""); setAiNotice("");
    try {
      const response = await fetch("/api/agent-setup/suggest", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domainId: department.id, description: aiDescription }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not suggest an agent setup."); return; }
      setAiNotice([result.reason, result.question].filter(Boolean).join(" "));
      if (result.match && result.draft) update(result.draft);
    } catch { setError("Could not suggest an agent setup. You can configure it manually."); }
    finally { setAiPending(false); }
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (!template || !draft.sourceTools.length) { setError("Choose a skill and at least one conversion tool."); return; }
    start(async () => {
      const result = await createContractAgent({ ...draft, domainId: department.id });
      if (result.error) { setError(result.error); return; }
      sessionStorage.removeItem(storageKey);
      router.push(`/agents/${result.created!.id}`);
    });
  }
  return <form className="agent-form agent-setup" onSubmit={submit}>
    {aiAvailable && <section className="agent-ai-first"><strong>Start with a description</strong>
      <p>AI can fill the supported skill and resources for you to review before creating a draft.</p>
      <label className="sr-only" htmlFor="agent-ai-description">Describe the agent</label>
      <textarea id="agent-ai-description" rows={3} minLength={12} maxLength={3000} value={aiDescription}
        onChange={(event) => setAiDescription(event.target.value)} placeholder="What should this agent produce from which sources?" />
      <button type="button" className="button button-secondary" disabled={aiPending || aiDescription.trim().length < 12}
        onClick={suggest}>{aiPending ? "Suggesting…" : "Suggest setup with AI"}</button>
      {aiNotice && <p className="agent-ai-notice" role="status">{aiNotice} Review the fields below before creating the draft.</p>}
    </section>}
    <label>Agent name<input required minLength={2} maxLength={100} value={draft.name}
      placeholder="Name this agent" onChange={(event) => update({ name: event.target.value })} /></label>
    <fieldset className="agent-setup-section"><legend>Skill <span>Required</span></legend>
      {agentTemplates.map((item) => <label key={item.id} className="agent-setup-choice">
        <input type="radio" name="agent-skill" checked={draft.templateId === item.id} onChange={() => update({ templateId: item.id })} />
        <span><strong>{agentSkill(item.skillId)?.name ?? item.title}</strong><small>{item.description}</small></span>
      </label>)}
      {template && <p className="field-hint">Adds <strong>{template.inputObjectName}</strong> → <strong>{template.outputObjectName}</strong> as required objects.</p>}
      {skill && <details className="agent-setup-instructions"><summary>View skill instructions</summary>
        <ul>{skill.instructions.map((line) => <li key={line}>{line}</li>)}</ul></details>}
    </fieldset>
    <fieldset className="agent-setup-section"><legend>Conversion tools <span>Choose at least one</span></legend>
      {(Object.keys(documentTools) as SourceTool[]).map((kind) => <label key={kind} className="agent-setup-choice">
        <input type="checkbox" checked={draft.sourceTools.includes(kind)}
          onChange={() => update({ sourceTools: toggle(draft.sourceTools, kind) })} />
        <span><strong>{documentTools[kind].name}</strong><small>{documentTools[kind].formats}</small></span>
      </label>)}
    </fieldset>
    <div className="agent-setup-resource-section"><details className="agent-setup-resources">
      <summary>Department resources <span>Optional · {draft.objectIds.length} objects, {draft.toolIds.length} tools selected</span></summary>
      <p className="field-hint">Reference objects and tools already in {department.name}. Selecting a tool also links its objects. Links do not grant record access.</p>
      {resources.objects.some((item) => item.id !== template?.inputObjectId && item.id !== template?.outputObjectId) &&
        <div className="agent-setup-resource-group"><h3>Objects</h3>
          {resources.objects.filter((item) => item.id !== template?.inputObjectId && item.id !== template?.outputObjectId)
            .map((item) => <label key={item.id} className="agent-setup-choice"><input type="checkbox"
              checked={draft.objectIds.includes(item.id)} onChange={() => update({ objectIds: toggle(draft.objectIds, item.id) })} />
              <span><strong>{item.name}</strong></span></label>)}
        </div>}
      <div className="agent-setup-resource-group"><h3>Tools</h3>
        {resources.tools.length ? resources.tools.map((item) => <label key={item.id} className="agent-setup-choice">
          <input type="checkbox" checked={draft.toolIds.includes(item.id)}
            onChange={() => update({ toolIds: toggle(draft.toolIds, item.id) })} />
          <span><strong>{item.name}</strong><small>{item.id === "organisation-chart" ?
            "Checks named owners in new proposals" : "Reference only for this skill"}</small></span>
        </label>) : <p className="field-hint">No department tools yet.</p>}
      </div>
    </details>
      <Link className="text-link agent-setup-template-link" href={departmentSettingsHref(department.id, "tools", {}, { fromAgent: true })}
        onClick={() => sessionStorage.setItem(storageKey, JSON.stringify(draft))}>Add tools from templates →</Link>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="agent-setup-footer"><p className="field-hint">Add guidance in agent settings</p>
      <button className="button button-primary" disabled={pending || !template || !draft.sourceTools.length}>
        {pending ? "Creating…" : "Create draft agent"}</button></div>
  </form>;
}
