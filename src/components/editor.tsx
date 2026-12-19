"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { answerProcessQuestion, assignDraftQuestion, revokeDraftQuestionAssignment, saveProcess } from "../../app/actions";
import { appRegisterHref, appRegisterResourceHref, type AppRegisterOrigin, type AppRegisterSelection } from "@/lib/app-register";
import { withDepartmentContext, type DepartmentSearch } from "@/lib/department-navigation";
import { aiReviewReasons, appDraftGuidance, type AppDraftGuidance } from "@/lib/ai-activity-types";
import { aiDraftSchema, definitionSchema, draftChanges, fieldTypes, needsHr, normalizeDraft, processFileSchema, ruleLabel, serviceFields, type Draft, type EditorInput } from "@/lib/process";
import { draftFromTemplate, processTemplates } from "@/lib/process-templates";
import { ProcessPreview } from "./process-preview";
import { RequestFields } from "./request-fields";
import { AiActivityReview } from "./ai-activity-review";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";
import { MenuDisclosure } from "./menu-disclosure";

type Account = { id: string; name: string };
type Field = Draft["fields"][number];
type PublishedDraft = { definition: Draft; ownerName: string | null; hrReviewerName: string | null };

const typeLabels: Record<Field["type"], string> = {
  text: "Short text", textarea: "Long text", date: "Date", select: "Dropdown",
};

type QuestionResolution = { id: number; question: string; answer: string; targetKind: "process" | "routing" | "field";
  targetKey: string | null; targetLabel: string; resolvedBy: string; resolvedAt: string; when: string };
type QuestionAssignment = { id: number; questionIndex: number; question: string; assigneeName: string;
  assignedBy: string; assignedAt: string; expiresAt: string; revokedBy: string | null;
  revokedAt: string | null; completedAt: string | null; expired: boolean };

function formatEditorTimestamp(value: string) {
  return new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short",
    timeZone: "Australia/Sydney" }).format(new Date(value));
}

export function ProcessEditor({ initial, accounts, service, canPublish, aiAvailable, publishedVersion, published, hasSavedChanges = false, initialNotice = "",
  ownershipEvents, questionHistory, questionAssignments, initialStartMode = "blank", initialTemplate = null, initialDomainId = null, departmentName, returnTo }: {
  service?: { members: Account[]; canChoose: boolean; published: { responderId: string; backupId: string } | null };
  initial: EditorInput; accounts: Account[]; canPublish: boolean; aiAvailable: boolean; publishedVersion: number | null;
  published?: PublishedDraft; hasSavedChanges?: boolean; initialNotice?: string;
  ownershipEvents: { id: number; fromName: string | null; toName: string; changedBy: string; when: string }[];
  questionHistory: QuestionResolution[];
  questionAssignments: QuestionAssignment[];
  initialStartMode?: "template" | "import" | "ai" | "blank";
  initialTemplate?: string | null;
  initialDomainId?: string | null;
  departmentName?: string;
  returnTo?: { from: AppRegisterOrigin; filters: AppRegisterSelection } | { from: "department"; context: DepartmentSearch };
}) {
  const router = useRouter();
  const [input, setInput] = useState(initial);
  const [version, setVersion] = useState(publishedVersion);
  const [baseline, setBaseline] = useState(published);
  const [savedChanges, setSavedChanges] = useState(hasSavedChanges);
  const [savedDraft, setSavedDraft] = useState(JSON.stringify(initial));
  const [description, setDescription] = useState("");
  useEffect(() => {
    if (initial.id || initialStartMode !== "ai") return;
    try {
      const key = `workshape-ai-draft:${initial.ownerId}`;
      const handoff = sessionStorage.getItem(key);
      if (handoff) {
        setDescription(handoff.slice(0, 1000));
        sessionStorage.removeItem(key);
      }
    } catch { /* The editor remains available for manual entry. */ }
  }, [initial.id, initial.ownerId, initialStartMode]);
  const [selectedTemplate, setSelectedTemplate] = useState(initialTemplate);
  const [startMode, setStartMode] = useState<"template" | "ai" | "import" | "blank">(initialStartMode);
  const [showStartOptions, setShowStartOptions] = useState(!initialTemplate && initialStartMode === "template");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(initialNotice);
  const [generating, setGenerating] = useState(false);
  const [tracedDraft, setTracedDraft] = useState<{ id: string; guidance: AppDraftGuidance | null } | null>(null);
  const [resolvingIndex, setResolvingIndex] = useState<number | null>(null);
  const [questionAnswers, setQuestionAnswers] = useState<Record<number, string>>({});
  const [questionTargets, setQuestionTargets] = useState<Record<number, string>>({});
  const [resolutions, setResolutions] = useState(questionHistory);
  const [assignments, setAssignments] = useState(questionAssignments);
  const [assignmentPeople, setAssignmentPeople] = useState<Record<number, string>>({});
  const [assignmentExpiry, setAssignmentExpiry] = useState<Record<number, string>>({});
  const [saving, startSaving] = useTransition();
  const [previewView, setPreviewView] = useState<"intake" | "routing">("intake");
  const [samples, setSamples] = useState<Record<string, string>>({});
  const errorRef = useRef<HTMLParagraphElement>(null);
  const detailsHeading = useRef<HTMLHeadingElement>(null);
  const publishDialog = useRef<HTMLDialogElement>(null);
  const [reviewingPublish, setReviewingPublish] = useState(false);
  const draft = input.draft;
  const cleanDraft = normalizeDraft(draft);
  const rule = draft.escalation;
  const routeFields = draft.fields.filter((field) => field.required && field.type === "select");
  const routedField = routeFields.find((field) => field.key === rule?.field);
  const sampleChoices = routedField?.options.filter(Boolean) ?? [];
  const hrSample = rule && sampleChoices.find((choice) => needsHr(draft, { [rule.field]: choice }));
  const managerSample = rule && sampleChoices.find((choice) => !needsHr(draft, { [rule.field]: choice }));
  const hrName = accounts.find((account) => account.id === input.hrReviewerId)?.name ?? "";
  const responder = service?.members.find((person) => person.id === input.responderId);
  const backup = service?.members.find((person) => person.id === input.backupId);
  const servicePath = `${responder?.name || "The selected responder"} receives new incidents and service requests directly. ` +
    (backup ? `${backup.name} handles new cases when the primary responder is the requester or has left the department.` :
      "Without a backup, the responder cannot submit to this form.");
  const ownerName = accounts.find((account) => account.id === input.ownerId)?.name;
  const busy = saving || generating || resolvingIndex !== null;
  const unsaved = savedDraft !== JSON.stringify(input);
  useUnsavedDraftWarning(unsaved);
  const readiness = definitionSchema.safeParse(cleanDraft);
  const definitionIssues = readiness.success ? [] : readiness.error.issues;
  const setupSteps = [
    { id: "process-details", label: "Details", issues: definitionIssues.filter(({ path }) => path[0] === "name" || path[0] === "purpose").map(({ message }) => message) },
    { id: "intake-fields", label: "Form questions", issues: definitionIssues.filter(({ path }) => path[0] === "fields").map(({ message }) => message) },
    { id: "decision-path", label: service ? "Responders" : "Reviewers", issues: [
      ...(service && !service.canChoose ? ["Ask the function owner to review department routing."] : []),
      ...(service?.canChoose && !responder ? ["Choose a department responder."] : []),
      ...(service && input.backupId && (!backup || backup.id === responder?.id) ? ["Choose a different backup responder or clear it."] : []),
      ...definitionIssues.filter(({ path }) => path[0] === "escalation").map(({ message }) => message),
      ...(rule && !input.hrReviewerId ? ["Assign an HR reviewer for exceptions."] : []),
    ] },
    ...(input.questions.length || resolutions.length ? [{ id: "draft-questions", label: "Draft questions",
      issues: input.questions.length ? ["Answer the open draft questions."] : [] }] : []),
  ];
  const blockers = setupSteps.flatMap(({ id, issues }) => [...new Set(issues)].map((issue) => ({ id, issue })));
  const nextStep = blockers[0];
  const publishReady = blockers.length === 0;
  const alreadyPublished = Boolean(version && !savedChanges && !unsaved);
  const changes = baseline ? [
    ...draftChanges(baseline.definition, cleanDraft),
    ...(service?.published && (service.published.responderId !== input.responderId || service.published.backupId !== input.backupId)
      ? ["Changed service responders"] : []),
    ...((ownerName ?? null) !== baseline.ownerName ? [`Form owner is now ${ownerName}`] : []),
    ...((hrName || null) !== baseline.hrReviewerName ? [hrName ? `HR reviewer is now ${hrName}` : "Removed the HR reviewer"] : []),
  ] : [];
  const mapFilters = returnTo && returnTo.from !== "department" ? returnTo.filters : { query: "", filter: "all" } as const;

  function resourceHref(href: string) {
    if (!returnTo) return href;
    return returnTo.from === "department" ? withDepartmentContext(href, returnTo.context)
      : appRegisterResourceHref(href, returnTo.filters, returnTo.from);
  }

  function tryRoute(choice: string | null | undefined) {
    if (!rule || !choice) return;
    setSamples((current) => ({ ...current, [rule.field]: choice }));
    setPreviewView("intake");
  }

  function setDraft(next: Draft) {
    setInput((current) => ({ ...current, draft: next }));
    setNotice("");
  }

  function changeField(key: string, change: Partial<Field>) {
    setDraft({ ...draft, fields: draft.fields.map((field) => field.key === key ? { ...field, ...change } : field) });
    if (change.type || change.options) setSamples((current) => ({ ...current, [key]: "" }));
  }

  function removeField(key: string) {
    setDraft({ ...draft, fields: draft.fields.filter((field) => field.key !== key),
      escalation: rule?.field === key ? { ...rule, field: "", value: "" } : rule });
    setSamples((current) => ({ ...current, [key]: "" }));
  }

  function addField() {
    const key = "field_" + crypto.randomUUID().replaceAll("-", "").slice(0, 12);
    setDraft({ ...draft, fields: [...draft.fields, { key, label: "", type: "text", required: false, options: [] }] });
  }

  function enableHrRoute() {
    const existing = cleanDraft.fields.find((field) =>
      field.required && field.type === "select" && new Set(field.options.filter(Boolean)).size >= 2);
    if (existing) {
      setDraft({ ...draft, escalation: { field: existing.key, operator: "equals", value: "" } });
    } else if (draft.fields.length < 20) {
      let key = "request_category";
      let suffix = 2;
      while (draft.fields.some((field) => field.key === key)) key = `request_category_${suffix++}`;
      setDraft({ ...draft, fields: [...draft.fields,
        { key, label: "Request category", type: "select", required: true, options: ["Standard request", "Exception"] }],
        escalation: { field: key, operator: "equals", value: "Exception" } });
      setNotice("Added a required Request category field. Review its choices and select an HR reviewer.");
    } else {
      report("Set an existing field to a required dropdown with at least two choices to add HR review.");
      return;
    }
    setPreviewView("routing");
  }

  function useTemplate(id: string) {
    const next = draftFromTemplate(id);
    if (!next) return;
    if ((draft.name || draft.purpose || draft.fields.length || input.questions.length) &&
      !window.confirm("Replace this unsaved form and routing with the selected template?")) return;
    setInput((current) => ({ ...current, draft: next, questions: [] }));
    setTracedDraft(null);
    setSelectedTemplate(id);
    setShowStartOptions(false);
    setSamples({});
    setError("");
    setNotice("");
    setPreviewView("routing");
    requestAnimationFrame(() => detailsHeading.current?.focus());
  }

  function chooseStartMode(mode: "template" | "ai" | "import" | "blank") {
    if (mode === "blank" && (draft.name || draft.purpose || draft.fields.length || input.questions.length)) {
      if (!window.confirm("Clear the unsaved form, routing, and questions to start blank?")) return;
      setInput((current) => ({ ...current, draft: { name: "", purpose: "", fields: [], escalation: null }, questions: [] }));
      setTracedDraft(null);
      setSelectedTemplate(null);
      setSamples({});
      setNotice("");
    }
    setStartMode(mode);
    if (mode !== "template") setShowStartOptions(false);
  }

  function report(message: string) {
    setError(message);
    requestAnimationFrame(() => errorRef.current?.focus());
  }

  function exportDefinition() {
    const valid = readiness;
    if (!valid.success) {
      report("Complete the publish checks before exporting this definition.");
      return;
    }
    const content = JSON.stringify({ format: "workshape-process", version: 1, definition: valid.data }, null, 2) + "\n";
    const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${(draft.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "process")}.daywide.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function importDefinition(file: File | undefined) {
    if (!file) return;
    if (file.size > 256_000) {
      report("Choose a Daywide JSON definition smaller than 256 KB.");
      return;
    }
    try {
      const parsed = processFileSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        report("This file is not a valid Daywide process definition. Check the file and try again.");
        return;
      }
      if (Boolean(parsed.data.definition.service) !== Boolean(draft.service)) {
        report("Import a service form into a Service requests draft and an approval form into an approval draft.");
        return;
      }
      if ((draft.name || draft.purpose || draft.fields.length) &&
        !window.confirm("Replace the form and routing in this editor with the imported definition?")) return;
      setInput((current) => ({ ...current, draft: parsed.data.definition }));
      setTracedDraft(null);
      setSelectedTemplate(null);
      setSamples({});
      setError("");
      setNotice("Definition imported.");
    } catch {
      report("Could not read this JSON file. Choose a Daywide process definition and try again.");
    }
  }

  async function generate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((draft.name || draft.purpose || draft.fields.length) && !window.confirm("Replace the form and routing in this editor with a new AI draft?")) return;
    setError("");
    setNotice("");
    setGenerating(true);
    try {
      const response = await fetch("/api/draft", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description, processId: input.id, domainId: input.id ? null : initialDomainId }),
      });
      const body = await response.json();
      if (!response.ok) {
        report(typeof body.error === "string" ? body.error : "OpenAI could not generate a draft.");
        return;
      }
      const result = aiDraftSchema.parse(body);
      const questions = [...new Set([...input.questions, ...result.questions])];
      if (questions.length > 15) {
        report("Resolve existing questions before generating another draft.");
        return;
      }
      setInput((current) => ({ ...current, draft: result.process, questions }));
      setTracedDraft(typeof body.traceId === "string" ? { id: body.traceId,
        guidance: typeof body.guidance === "string" && Object.hasOwn(appDraftGuidance, body.guidance)
          ? body.guidance as AppDraftGuidance : null } : null);
      setSelectedTemplate(null);
      setSamples({});
      setNotice(questions.length
        ? "Draft generated. Review the open questions below before publishing."
        : "Draft generated. Review its fields and routing before publishing.");
    } catch {
      report("Could not generate a draft. Try again or continue manually.");
    } finally {
      setGenerating(false);
    }
  }

  function save(publish: boolean) {
    setError("");
    setNotice("");
    startSaving(async () => {
      try {
        const result = await saveProcess(input, publish, input.id ? null : initialDomainId);
        if (!result.saved) {
          report(result.error ?? "Could not save the form.");
          return;
        }
        const next = { ...input, draft: cleanDraft, id: result.saved.id, revision: result.saved.revision };
        setInput(next);
        setSavedDraft(JSON.stringify(next));
        setVersion(result.saved.version);
        setSavedChanges(result.saved.hasChanges);
        if (publish) {
          setBaseline({ definition: cleanDraft, ownerName: ownerName ?? null, hrReviewerName: hrName || null });
          publishDialog.current?.close();
        }
        setNotice(publish ? `Version ${result.saved.version} is published.` : "Draft saved.");
        if (!input.id) router.replace(resourceHref(`/processes/${next.id}/edit?saved=${publish ? "published" : "draft"}`));
        else router.refresh();
      } catch {
        report("The form could not be saved. Try again.");
      }
    });
  }

  async function resolveQuestion(index: number) {
    if (!input.id || unsaved) {
      report("Save the draft before answering a question.");
      return;
    }
    setError("");
    setNotice("");
    setResolvingIndex(index);
    try {
      const data = new FormData();
      data.set("processId", input.id);
      data.set("expectedRevision", String(input.revision));
      data.set("questionIndex", String(index));
      data.set("answer", questionAnswers[index] ?? "");
      data.set("target", questionTargets[index] ?? "process");
      const result = await answerProcessQuestion(data);
      if (!result.resolved) {
        report(result.error ?? "Could not record the answer.");
        return;
      }
      const next = { ...input, revision: result.resolved.revision,
        questions: input.questions.filter((_, questionIndex) => questionIndex !== index) };
      setInput(next);
      setSavedDraft(JSON.stringify(next));
      setSavedChanges(true);
      setResolutions((current) => [{ ...result.resolved!, when: formatEditorTimestamp(result.resolved!.resolvedAt) }, ...current]);
      setAssignments((current) => current.map((item) => item.revokedAt || item.completedAt ? item :
        item.questionIndex === index ? { ...item, completedAt: result.resolved!.resolvedAt } :
        item.questionIndex > index ? { ...item, questionIndex: item.questionIndex - 1 } : item));
      setQuestionAnswers((current) => Object.fromEntries(Object.entries(current)
        .filter(([key]) => Number(key) !== index).map(([key, value]) => [Number(key) > index ? Number(key) - 1 : Number(key), value])));
      setQuestionTargets((current) => Object.fromEntries(Object.entries(current)
        .filter(([key]) => Number(key) !== index).map(([key, value]) => [Number(key) > index ? Number(key) - 1 : Number(key), value])));
      setNotice("Answer recorded. Review the draft before publishing.");
      router.refresh();
    } catch {
      report("Could not record the answer. Try again.");
    } finally {
      setResolvingIndex(null);
    }
  }

  async function assignQuestion(index: number) {
    if (!input.id || unsaved) { report("Save the draft before assigning a question."); return; }
    const localExpiry = assignmentExpiry[index];
    if (!localExpiry || Number.isNaN(Date.parse(localExpiry))) {
      report("Choose when this assignment expires.");
      return;
    }
    const expiresAt = new Date(localExpiry).toISOString();
    const data = new FormData();
    data.set("processId", input.id);
    data.set("expectedRevision", String(input.revision));
    data.set("questionIndex", String(index));
    data.set("assigneeId", assignmentPeople[index] ?? "");
    data.set("expiresAt", expiresAt);
    setError(""); setNotice(""); setResolvingIndex(index);
    try {
      const result = await assignDraftQuestion(data);
      if (!result.assignment) { report(result.error ?? "Could not assign the question."); return; }
      setAssignments((current) => [{ ...result.assignment!, expired: false }, ...current.map((item) =>
        item.questionIndex === index && !item.revokedAt && !item.completedAt
          ? { ...item, revokedBy: result.assignment!.assignedBy, revokedAt: result.assignment!.assignedAt } : item)]);
      setNotice(`Question assigned to ${result.assignment.assigneeName}.`);
      router.refresh();
    } catch { report("Could not assign the question. Try again."); }
    finally { setResolvingIndex(null); }
  }

  async function revokeAssignment(assignmentId: number) {
    const data = new FormData();
    data.set("assignmentId", String(assignmentId));
    setError(""); setNotice(""); setResolvingIndex(-1);
    try {
      const result = await revokeDraftQuestionAssignment(data);
      if (!result.revoked) { report(result.error ?? "Could not revoke the assignment."); return; }
      setAssignments((current) => current.map((item) => item.id === assignmentId
        ? { ...item, revokedBy: result.revoked!.revokedBy, revokedAt: result.revoked!.revokedAt } : item));
      setNotice("Question assignment revoked.");
      router.refresh();
    } catch { report("Could not revoke the assignment. Try again."); }
    finally { setResolvingIndex(null); }
  }

  return <>
    <header className="page-heading editor-heading">
      <div><h1>{input.id ? draft.name || "Untitled form" : "New request form"}</h1>
        <p>{input.id && version ? <Link className="text-link" href={resourceHref(`/processes/${input.id}/request`)}
          aria-label={`Open published form, version ${version}`}>Version {version} is live</Link> :
          !input.id && !unsaved ? selectedTemplate ? "Template preview · Not saved" : "Draft · Not saved" : "Draft"}
          {unsaved ? " · Unsaved changes" : version && savedChanges && " · Draft saved"}
          {departmentName && ` · ${departmentName}`}
          {!canPublish && ownerName && ` · Owned by ${ownerName}`}
        </p></div>
      <div className="button-group">
        {(input.id || readiness.success) && <MenuDisclosure className="editor-form-options">
          <summary className="button button-text" aria-label="More form actions">More</summary>
          <div className="panel">
            {input.id && version && <Link className="button button-text" href={appRegisterHref(mapFilters, { view: "map", processId: input.id })}>View on form map</Link>}
            <button className="button button-text" type="button" onClick={exportDefinition} disabled={busy || !readiness.success}>Export JSON</button>
          </div>
        </MenuDisclosure>}
        <button className="button button-secondary" type="button" onClick={() => save(false)} disabled={busy}>Save draft</button>
        {canPublish && <button className="button button-primary" type="button" onClick={() => {
          setError("");
          setReviewingPublish(true);
          publishDialog.current?.showModal();
        }} disabled={busy} aria-haspopup="dialog">Review and publish</button>}
      </div>
    </header>
    {error && !reviewingPublish && <p ref={errorRef} tabIndex={-1} className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice success" role="status">{notice}</p>}
    <div className="editor-guide">
      <nav aria-label="Editor sections">{setupSteps.map((step) =>
        <a key={step.id} href={`#${step.id}`}>{step.label}</a>)}
        <a href="#process-preview">Preview</a>
      </nav>
      <p id="publish-readiness" role="status">{nextStep && (draft.name || draft.fields.length || input.id)
        ? <a href={`#${nextStep.id}`}>{nextStep.issue}</a>
        : publishReady && !alreadyPublished ? canPublish ? "Ready to publish" : "Ready for the HR owner to publish" : null}</p>
    </div>
    <div className="editor-grid">
      <div className="panel editor-record">
        {!input.id && <section className="editor-section" aria-label="Starting point">
          <div className="editor-source">
            {showStartOptions ? <h2>Starting point</h2> :
              <p>{processTemplates.find((template) => template.id === selectedTemplate)?.title ?? { template: "Templates", blank: "Blank form", import: "Daywide file", ai: "AI draft" }[startMode]}</p>}
            <button type="button" className="button button-text" aria-expanded={showStartOptions} aria-controls="draft-source-options"
              onClick={() => setShowStartOptions(!showStartOptions)}>{showStartOptions ? "Hide options" : "Change starting point"}</button>
          </div>
          <div id="draft-source-options" hidden={!showStartOptions}>
            <div className="start-methods workspace-views" role="group" aria-label="Starting method">
              {([ ["template", "Templates"], ["blank", "Blank"], ["import", "Import JSON"], ["ai", "Draft with AI"] ] as const)
                .filter(([mode]) => aiAvailable || mode !== "ai")
                .map(([mode, label]) => <button key={mode} type="button"
                  aria-pressed={startMode === mode} disabled={busy} onClick={() => chooseStartMode(mode)}>{label}</button>)}
            </div>
            {startMode === "template" && <ul className="template-list">{processTemplates.filter((item) => !item.draft.service).map((template) => <li key={template.id}>
              <button type="button" disabled={busy || selectedTemplate === template.id} onClick={() => useTemplate(template.id)}>
                <span><strong>{template.title}</strong><small>{template.route}</small></span>
                <span className="template-action">{selectedTemplate === template.id ? "Selected" : "Use template"}</span>
              </button>
            </li>)}</ul>}
          </div>
        </section>}
        {(input.id || startMode === "import") && <details id="import-process" className="editor-section editor-ai" open={!input.id}>
          <summary>Import a Daywide form</summary>
          <label>Daywide JSON file
            <input type="file" accept=".json,application/json" onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void importDefinition(file);
            }} disabled={busy} />
          </label>
        </details>}
        {!service && aiAvailable && (input.id || startMode === "ai") && <details className="editor-section editor-ai" open={!input.id}>
          <summary>Draft with AI</summary>
          <form className="stack" onSubmit={generate}>
            <label>What should people be able to request?
              <textarea rows={3} minLength={12} maxLength={6000} required value={description}
                onChange={(event) => setDescription(event.target.value)} disabled={busy}
                aria-describedby="description-hint" />
            </label>
            <p id="description-hint" className="field-hint">Describe what people should provide, who should review it, and any exceptions.</p>
            <div><button className="button button-secondary" disabled={busy}>{generating ? "Generating draft…" : "Generate draft"}</button></div>
          </form>
          {tracedDraft && <details className="ai-trace-details editor-draft-rating">
            <summary>Score this AI draft</summary>
            {tracedDraft.guidance && <p className="field-hint">Feedback guidance · {aiReviewReasons[tracedDraft.guidance]}</p>}
            <AiActivityReview key={tracedDraft.id} id={tracedDraft.id} refreshOnSave={false} />
            <Link className="ai-inline-trace-link" href={`/ai-activity?trace=${tracedDraft.id}`} target="_blank">View trace ↗</Link>
          </details>}
        </details>}
        <fieldset className="editor-fields" disabled={busy}>
          <section id="process-details" className="editor-section" tabIndex={-1}>
            <h2 ref={detailsHeading} tabIndex={-1}>Form details</h2>
            <div className="stack">
              <label>Form name<input value={draft.name} maxLength={100}
                placeholder="e.g. Request new equipment"
                onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
              <label>Purpose<textarea value={draft.purpose} rows={2} maxLength={1000}
                placeholder="When should someone use this form?"
                onChange={(event) => setDraft({ ...draft, purpose: event.target.value })} /></label>
              {canPublish && <><label>Form owner<select value={input.ownerId} onChange={(event) => setInput({ ...input, ownerId: event.target.value })}>
                  {accounts.map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}
                </select></label>{input.id && <p className="field-hint">The owner can edit this form and manage its links.</p>}</>}
              {ownershipEvents.length > 0 && <details className="ownership-history">
                <summary>Ownership history</summary>
                <ol>{ownershipEvents.map((event) => <li key={event.id}>
                  <strong>{event.fromName ? `${event.fromName} → ${event.toName}` : `Assigned to ${event.toName}`}</strong>
                  <span>{event.changedBy} · {event.when}</span>
                </li>)}</ol>
              </details>}
            </div>
          </section>
          <section id="intake-fields" className="editor-section" tabIndex={-1}>
            <div className="section-heading"><h2>Form questions</h2><button type="button" className="button button-secondary"
              onClick={addField} disabled={draft.fields.length >= 20}>Add question</button></div>
            {!draft.fields.length && <p className="muted">Add the questions employees will answer.</p>}
            {draft.fields.length > 0 && !service && <div className="editor-field-row editor-field-columns" aria-hidden="true">
              <span>Field label</span><span>Type</span><span>Required</span><span />
            </div>}
            <div className="editor-field-list">
              {draft.fields.map((field, index) => service && serviceFields.some((item) => item.key === field.key) ?
                <div className="field-card" key={field.key}>
                  <label>{field.key === "summary" ? "Summary" : field.key === "request_type" ? "Request type" : "Urgency"} label
                    <input value={field.label} maxLength={120} onChange={(event) => changeField(field.key, { label: event.target.value })} />
                  </label>
                  <small className="muted">Required for the work queue · {field.options.join(", ") || "Short text"}</small>
                </div> : <fieldset className={service ? "field-card service-field" : "field-card"} key={field.key}>
                <legend className="sr-only">Field {index + 1}</legend>
                <div className="editor-field-row">
                  <label><span className="editor-field-label">Label</span><input value={field.label} maxLength={120} onChange={(event) => changeField(field.key, { label: event.target.value })} /></label>
                  <label><span className="editor-field-label">Type</span><select value={field.type} onChange={(event) => changeField(field.key, { type: event.target.value as Field["type"] })}>
                    {fieldTypes.map((type) => <option value={type} key={type}>{typeLabels[type]}</option>)}
                  </select></label>
                  <label className="checkbox"><input type="checkbox" checked={field.required} onChange={(event) => changeField(field.key, { required: event.target.checked })} />
                    <span className="editor-field-label">Required</span></label>
                  <button type="button" className="button button-text" aria-label={`Remove field ${index + 1}`} onClick={() => removeField(field.key)}>Remove</button>
                </div>
                {field.type === "select" && <label>Choices, one per line
                  <textarea rows={3} value={field.options.join("\n")} onChange={(event) => changeField(field.key, { options: event.target.value.split("\n") })} />
                </label>}
              </fieldset>)}
            </div>
          </section>
          <section id="decision-path" className="editor-section" tabIndex={-1}>
            <h2>{service ? "Who handles service requests?" : "Who reviews requests?"}</h2>
            {service && !service.canChoose ? <p className="muted">The function owner can set responders. You can still edit the form questions.</p> : service ? <div className="stack">
              <p className="field-hint">Anyone signed in can submit. Only the requester and assigned responder can read each case.</p>
              <label>Department responder<select value={input.responderId ?? ""} onChange={(event) => {
                setInput({ ...input, responderId: event.target.value });
                setPreviewView("routing");
              }}>
                <option value="">Choose a member</option>
                {input.responderId && !responder && <option value={input.responderId}>Former member · choose a replacement</option>}
                {service.members.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select></label>
              <label>Backup responder<select value={input.backupId ?? ""} onChange={(event) => setInput({ ...input, backupId: event.target.value })}>
                <option value="">No backup</option>
                {input.backupId && !backup && <option value={input.backupId}>Former member · choose a replacement</option>}
                {service.members.map((person) => <option key={person.id} value={person.id} disabled={person.id === input.responderId}>{person.name}</option>)}
              </select></label>
              <p className="field-hint">{responder ? servicePath : "Choose a current department member. Add members in Department settings."}</p>
            </div> : <div className="stack">
              <fieldset className="workflow-mode"><legend>After manager approval</legend><div className="workflow-options">
                <label className="workflow-option"><input type="radio" name="workflow-mode"
                  checked={!rule} onChange={() => { setDraft({ ...draft, escalation: null }); setPreviewView("routing"); }} />
                  <span><strong>Manager decides</strong><small>The manager’s approval is final.</small></span></label>
                <label className="workflow-option"><input type="radio" name="workflow-mode"
                  checked={Boolean(rule)} onChange={enableHrRoute} />
                  <span><strong>HR reviews exceptions</strong><small>Approved requests matching a field choice go to HR.</small></span></label>
              </div></fieldset>
              {rule && <>
                <label>Routing field<select value={routedField?.key ?? ""} onChange={(event) => {
                  setDraft({ ...draft, escalation: { ...rule, field: event.target.value, value: "" } });
                }}><option value="">Choose a required dropdown</option>
                  {routeFields.map((field) => <option value={field.key} key={field.key}>{field.label || "Unlabeled field"}</option>)}</select></label>
                <div className="field-grid">
                  <label>Condition<select value={rule.operator}
                    onChange={(event) => setDraft({ ...draft, escalation: { ...rule, operator: event.target.value === "equals" ? "equals" : "does_not_equal" } })}>
                    <option value="equals">Is</option><option value="does_not_equal">Is not</option>
                  </select></label>
                  <label>Choice<select value={rule.value} onChange={(event) => setDraft({ ...draft, escalation: { ...rule, value: event.target.value } })}>
                    <option value="">Select a choice</option>
                    {[...new Set(routedField?.options.map((option) => option.trim()).filter(Boolean))].map((option) => <option key={option}>{option}</option>)}
                  </select></label>
                </div>
                <label>HR reviewer<select value={input.hrReviewerId} onChange={(event) => setInput({ ...input, hrReviewerId: event.target.value })}>
                  <option value="">Assign a reviewer</option>{accounts.map((account) => <option value={account.id} key={account.id}>{account.name}</option>)}</select></label>
              </>}
            </div>}
          </section>
        </fieldset>
        {(input.questions.length > 0 || resolutions.length > 0) && <section id="draft-questions" className="editor-section editor-questions" tabIndex={-1}>
          <h2>Draft questions</h2>
          {input.questions.length > 0 ? <>
            <p className="field-hint">Record an answer for each question. Update the relevant draft section, then publish.</p>
            {(!input.id || unsaved) && <p className="field-hint">Save the draft to answer these questions.</p>}
            <ol className="question-list">{input.questions.map((question, index) => {
              const assignment = assignments.find((item) => item.questionIndex === index && !item.revokedAt && !item.completedAt);
              return <li key={`${question}-${index}`}>
              <p><strong>{question}</strong></p>
              {assignment && <p className="question-assignment">Assigned to {assignment.assigneeName} until {formatEditorTimestamp(assignment.expiresAt)}
                  {assignment.expired && " · Expired"}
                  <button type="button" className="button button-text" disabled={busy} onClick={() => void revokeAssignment(assignment.id)}>Revoke</button></p>}
              <label>Answer<textarea rows={2} maxLength={4000} value={questionAnswers[index] ?? ""}
                onChange={(event) => setQuestionAnswers((current) => ({ ...current, [index]: event.target.value }))}
                disabled={busy} /></label>
              <label>Applies to<select value={questionTargets[index] ?? "process"} disabled={busy}
                onChange={(event) => setQuestionTargets((current) => ({ ...current, [index]: event.target.value }))}>
                <option value="process">App details</option><option value="routing">Routing</option>
                {draft.fields.map((field) => <option key={field.key} value={`field:${field.key}`}>Field: {field.label || field.key}</option>)}
              </select></label>
              <button type="button" className="button button-secondary" disabled={busy || !input.id || unsaved || !(questionAnswers[index] ?? "").trim()}
                onClick={() => void resolveQuestion(index)}>{resolvingIndex === index ? "Recording…" : "Record answer"}</button>
              <div className="question-delegation"><p className="field-hint">Delegate this answer only. The assignee cannot edit or publish the app.</p>
                <label>Assign to<select value={assignmentPeople[index] ?? ""} disabled={busy}
                  onChange={(event) => setAssignmentPeople((current) => ({ ...current, [index]: event.target.value }))}>
                  <option value="">Choose an HR colleague</option>
                  {accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                </select></label>
                <label>Access expires<input type="datetime-local" value={assignmentExpiry[index] ?? ""} disabled={busy}
                  onChange={(event) => setAssignmentExpiry((current) => ({ ...current, [index]: event.target.value }))} /></label>
                <button type="button" className="button button-secondary" disabled={busy || !input.id || unsaved || !assignmentPeople[index] || !assignmentExpiry[index]}
                  onClick={() => void assignQuestion(index)}>{assignment ? "Reassign question" : "Assign question"}</button>
              </div>
            </li>})}</ol>
          </> : <p className="field-hint">All questions have recorded answers.</p>}
          {resolutions.length > 0 && <details className="question-history"><summary>Answered questions ({resolutions.length})</summary>
            <ol>{resolutions.map((item) => <li key={item.id}><strong>{item.question}</strong>
              <p>{item.answer}</p><span>{item.targetLabel} · {item.resolvedBy} · {item.when}</span></li>)}</ol>
          </details>}
          {assignments.length > 0 && <details className="question-history"><summary>Assignment history ({assignments.length})</summary>
            <ol>{assignments.map((item) => <li key={item.id}><strong>{item.question}</strong>
              <p>{item.assigneeName} · Assigned by {item.assignedBy} · Expires {formatEditorTimestamp(item.expiresAt)}</p>
              <span>{item.completedAt ? "Answered" : item.revokedAt ? `Revoked by ${item.revokedBy}` :
                item.expired ? "Expired" : "Open"}</span></li>)}</ol>
          </details>}
        </section>}
      </div>
      <aside id="process-preview" className="panel editor-preview" aria-label="App preview">
        <div className="editor-preview-header"><h2>Preview</h2>
          <div className="workspace-views editor-preview-views" role="group" aria-label="Preview options">
            <button type="button" aria-pressed={previewView === "intake"} onClick={() => setPreviewView("intake")}>Form</button>
            <button type="button" aria-pressed={previewView === "routing"} onClick={() => setPreviewView("routing")}>Routing</button>
          </div>
        </div>
        <div className="editor-section">
          {rule && routedField && rule.value && <div className="sample-actions">
            <span>Try a route</span>
            <button type="button" className="button button-text" disabled={!managerSample}
              onClick={() => tryRoute(managerSample)}>Routine</button>
            <button type="button" className="button button-text" disabled={!hrSample}
              onClick={() => tryRoute(hrSample)}>HR exception</button>
          </div>}
          {previewView === "routing" ? <ProcessPreview draft={draft} hrName={hrName} servicePath={servicePath} /> :
            draft.fields.length ? <div className="stack">
              <RequestFields fields={draft.fields} values={samples}
                onValueChange={(key, value) => setSamples((current) => ({ ...current, [key]: value }))} />
              {rule && routedField && rule.value && Object.hasOwn(samples, rule.field) && samples[rule.field] && <p className="notice" role="status">
                {needsHr(draft, samples) ? "If the manager approves, this request goes to HR." : "The manager makes the final decision on this request."}
              </p>}
            </div> : <p className="muted">Add fields to preview the form.</p>}
        </div>
        {!canPublish && blockers.length > 0 && <details className="editor-section publish-checks">
          <summary>Publish checks <small>{blockers.length} remaining</small></summary>
          <ul>{blockers.map(({ id, issue }) =>
            <li key={issue}><a className="text-link" href={`#${id}`}>{issue}</a></li>)}</ul>
        </details>}
      </aside>
    </div>
    {canPublish && <dialog ref={publishDialog} className="workspace-dialog publish-dialog" aria-labelledby="publish-dialog-title"
      onCancel={(event) => { if (saving) event.preventDefault(); }} onClose={() => setReviewingPublish(false)}>
      <header className="workspace-dialog-header">
        <div>
          <h2 id="publish-dialog-title">Review and publish</h2>
          <p className="muted">{cleanDraft.name || "Untitled form"} · {alreadyPublished ? "Live version" : "Next version"} {alreadyPublished ? version : (version ?? 0) + 1}</p>
        </div>
      </header>
      <div className="workspace-dialog-body stack">
        {alreadyPublished ? <p>This draft is already published.</p> :
          <p>New requests use this version. Existing requests keep their starting version.</p>}
        {blockers.length > 0 && <div className="publish-dialog-section">
          <h3>Fix before publishing</h3>
          <ul>{blockers.map(({ id, issue }) => <li key={issue}>
            <a className="text-link" href={`#${id}`} onClick={(event) => {
              event.preventDefault();
              publishDialog.current?.close();
              document.getElementById(id)?.focus();
            }}>{issue}</a>
          </li>)}</ul>
        </div>}
        {version && changes.length > 0 && <div className="publish-dialog-section">
          <h3>Changes since version {version}</h3>
          <ul>{changes.map((change, index) => <li key={index}>{change}</li>)}</ul>
        </div>}
        {!alreadyPublished && publishReady && <div className="publish-dialog-section">
          <h3>{service ? "Service routing" : "Approval path"}</h3>
          <p>{service ? servicePath : rule ? `The manager reviews first. When ${ruleLabel(cleanDraft)}, an approved request goes to ${hrName} for the final decision.` :
            "The requester’s manager makes the final decision."}</p>
        </div>}
        {error && reviewingPublish && <p ref={errorRef} tabIndex={-1} className="notice error" role="alert">{error}</p>}
      </div>
      <footer className="publish-dialog-actions button-group">
        <button type="button" className="button button-secondary" onClick={() => publishDialog.current?.close()}
          disabled={saving}>Back to editor</button>
        <button type="button" className="button button-primary" onClick={() => save(true)}
          disabled={busy || !publishReady || alreadyPublished}>{saving ? "Publishing…" : `Publish version ${(version ?? 0) + 1}`}</button>
      </footer>
    </dialog>}
  </>;
}
