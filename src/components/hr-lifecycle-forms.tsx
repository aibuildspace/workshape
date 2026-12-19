"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { lifecycleMutation } from "../../app/hr/actions";
import { lifecycleArrangements, lifecycleDueDate, lifecycleLabels, starterChecklists, weekdayAlternative,
  type ChecklistItem, type LifecycleKind } from "@/lib/hr-lifecycle-fields";

type Person = { id: string; name: string };
type DraftTask = { key: number; title: string; offset: string; assigneeId: string };
const dateLabel = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const offsetLabel = (offset: number) => offset === 0 ? "On the target date" :
  `${Math.abs(offset)} ${Math.abs(offset) === 1 ? "day" : "days"} ${offset < 0 ? "before" : "after"}`;

export function LifecycleBuilder({ domainId, baseHref, kind, employees, assignees, coordinatorId, aiAvailable }: {
  domainId: string; baseHref: string; kind: LifecycleKind; employees: (Person & { jobTitle: string })[];
  assignees: Person[]; coordinatorId: string; aiAvailable: boolean;
}) {
  const router = useRouter();
  const fieldId = useId();
  const requestId = useRef<string>(null);
  const nextKey = useRef(starterChecklists[kind].length);
  const [employeeId, setEmployee] = useState("");
  const [targetDate, setTarget] = useState("");
  const [arrangement, setArrangement] = useState<keyof typeof lifecycleArrangements>("standard");
  const [tasks, setTasks] = useState<DraftTask[]>(() => starterChecklists[kind].map(({ title, offset }, key) =>
    ({ key, title, offset: String(offset), assigneeId: coordinatorId })));
  const [proposal, setProposal] = useState<ChecklistItem[] | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestionError, setSuggestionError] = useState("");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function edit(key: number, update: Partial<Omit<DraftTask, "key">>) {
    setTasks((current) => current.map((task) => task.key === key ? { ...task, ...update } : task));
  }

  async function suggest() {
    setSuggesting(true);
    setSuggestionError("");
    setProposal(null);
    const message = "The checklist suggestion is unavailable. Continue with the editable tasks below.";
    try {
      const response = await fetch(`/api/hr/${encodeURIComponent(domainId)}/checklist`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, arrangement }),
      });
      const data = await response.json().catch(() => null) as { tasks?: ChecklistItem[]; error?: string } | null;
      if (!response.ok || !Array.isArray(data?.tasks)) { setSuggestionError(data?.error ?? message); return; }
      setProposal(data.tasks);
    } catch { setSuggestionError(message); }
    finally { setSuggesting(false); }
  }

  function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    requestId.current ??= crypto.randomUUID();
    startTransition(async () => {
      try {
        const result = await lifecycleMutation(domainId, "create", { id: requestId.current, kind, employeeId, targetDate,
          tasks: tasks.map(({ title, offset, assigneeId }) => ({ title, offset: Number(offset), assigneeId })) });
        if (!result.id) { setError(result.error ?? "The plan could not be saved."); return; }
        const url = new URL(baseHref, window.location.origin);
        url.searchParams.set("plan", result.id);
        router.push(url.pathname + url.search);
      } catch { setError("The plan could not be saved. Try again."); }
    });
  }

  return <form className="hr-builder panel content-panel" onSubmit={create}>
    <div className="hr-builder-header">
      <h2>New {lifecycleLabels[kind].toLowerCase()} plan</h2>
      <div className="hr-fields">
        <label><span id={`${fieldId}-employee`}>Employee</span>
          <select aria-labelledby={`${fieldId}-employee`} value={employeeId} required onChange={(event) => setEmployee(event.target.value)} disabled={pending}>
          <option value="">Choose an employee</option>
          {employees.map(({ id, name, jobTitle }) => <option key={id} value={id}>{name}{jobTitle ? ` · ${jobTitle}` : ""}</option>)}
        </select></label>
        <label>{kind === "onboarding" ? "Start date" : "Last working day"}
          <input type="date" value={targetDate} required onChange={(event) => setTarget(event.target.value)} disabled={pending} />
        </label>
      </div>
    </div>
    {aiAvailable && <details className="hr-suggest">
      <summary>Draft checklist with AI</summary>
      <div className="hr-suggest-controls">
        <label><span id={`${fieldId}-arrangement`}>Work arrangement</span>
          <select aria-labelledby={`${fieldId}-arrangement`} value={arrangement} disabled={suggesting || pending}
          onChange={(event) => { setArrangement(event.target.value as typeof arrangement); setProposal(null); }}>
          {Object.entries(lifecycleArrangements).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <button type="button" className="button button-secondary" disabled={suggesting || pending} onClick={() => void suggest()}>
          {suggesting ? "Drafting…" : "Suggest checklist"}</button>
      </div>
      <p className="muted">AI receives the transition type, work arrangement, and starter checklist.</p>
      {suggestionError && <p className="form-error" role="alert">{suggestionError}</p>}
      {proposal && <div className="hr-suggestion">
        <h3>Suggested tasks</h3>
        <ul>{proposal.map(({ title, offset }, index) => <li key={index}>{title} <small>{offsetLabel(offset)}</small></li>)}</ul>
        <button type="button" className="button button-secondary" disabled={pending} onClick={() => {
          const assigneesByTitle = new Map(tasks.map(({ title, assigneeId }) => [title, assigneeId]));
          setTasks(proposal.map(({ title, offset }) => ({
            key: nextKey.current++, title, offset: String(offset), assigneeId: assigneesByTitle.get(title) ?? coordinatorId,
          })));
          setProposal(null);
        }}>Use suggested tasks</button>
      </div>}
    </details>}
    <fieldset className="hr-draft-tasks" disabled={pending}>
      <legend>Tasks</legend>
      {tasks.map(({ key, title, offset, assigneeId }) => {
        const due = offset.trim() ? lifecycleDueDate(targetDate, Number(offset)) : null;
        const weekend = due ? weekdayAlternative(targetDate, Number(offset)) : null;
        const dueId = `${fieldId}-due-${key}`;
        return <div key={key} className="hr-draft-task">
          <label>Task<input value={title} required minLength={2} maxLength={120} onChange={(event) => edit(key, { title: event.target.value })} /></label>
          <div className="hr-task-date">
            <label>Days from target<input type="number" min={-365} max={365} required value={offset}
              aria-describedby={dueId} onChange={(event) => edit(key, { offset: event.target.value })} /></label>
            <small id={dueId} aria-live="polite">{due && <>Due {dateLabel.format(new Date(due))}
              {weekend && <strong> · Weekend</strong>}</>}</small>
            {weekend?.date && <button type="button" className="button button-text"
              aria-label={`Use ${dateLabel.format(new Date(weekend.date))} for ${title || "task"}`}
              onClick={event => {
                event.currentTarget.parentElement?.querySelector("input")?.focus();
                edit(key, { offset: String(weekend.offset) });
              }}>Use {dateLabel.format(new Date(weekend.date))}</button>}
          </div>
          <label><span id={`${fieldId}-assignee-${key}`}>Assignee</span>
            <select aria-labelledby={`${fieldId}-assignee-${key}`} value={assigneeId} required onChange={(event) => edit(key, { assigneeId: event.target.value })}>
            {assignees.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <button type="button" className="button button-text" disabled={tasks.length < 2}
            aria-label={`Remove ${title || "task"}`} onClick={() => setTasks((current) => current.filter((task) => task.key !== key))}>Remove</button>
        </div>;
      })}
      <p className="muted">Offsets use calendar days. Use a negative number for a task due before the target date.</p>
      <button type="button" className="button button-secondary" disabled={tasks.length >= 20}
        onClick={() => setTasks([...tasks, { key: nextKey.current++, title: "", offset: "0", assigneeId: coordinatorId }])}>Add task</button>
    </fieldset>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div><button type="submit" className="button button-primary" disabled={pending}>{pending ? "Creating…" : "Create plan"}</button></div>
  </form>;
}

export function LifecycleTaskControls({ domainId, id, revision, assigneeId, people, canComplete }: {
  domainId: string; id: string; revision: number; assigneeId?: string; people?: Person[]; canComplete: boolean;
}) {
  const router = useRouter();
  const [assignee, setAssignee] = useState(assigneeId ?? "");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function update(action: "complete" | "reassign") {
    setError("");
    startTransition(async () => {
      try {
        const result = await lifecycleMutation(domainId, "task", action === "complete" ? { id, revision, action } :
          { id, revision, action, assigneeId: assignee });
        if (result.error) setError(result.error);
        else router.refresh();
      } catch { setError("The task could not be updated. Try again."); }
    });
  }

  return <div className="hr-task-controls">
    {people && <div className="hr-reassign">
      <select value={assignee} onChange={(event) => setAssignee(event.target.value)} aria-label="New assignee" disabled={pending}>
        {!people.some(({ id }) => id === assigneeId) && <option value={assigneeId}>Choose a current member</option>}
        {people.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
      <button type="button" className="button button-secondary" disabled={pending || assignee === assigneeId}
        onClick={() => update("reassign")}>Reassign</button>
    </div>}
    {canComplete && <button type="button" className="button button-primary" disabled={pending}
      onClick={() => update("complete")}>Mark complete</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

export function CancelLifecyclePlan({ domainId, id }: { domainId: string; id: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  return <details className="panel content-panel hr-history">
    <summary>Cancel plan</summary>
    <p className="muted">Cancelling removes open tasks from Work and keeps this plan’s history.</p>
    <button type="button" className="button button-danger" disabled={pending} onClick={() => {
      setError("");
      startTransition(async () => {
        try {
          const result = await lifecycleMutation(domainId, "cancel", id);
          if (result.error) setError(result.error); else router.refresh();
        } catch { setError("The plan could not be cancelled. Try again."); }
      });
    }}>Cancel this plan</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </details>;
}
