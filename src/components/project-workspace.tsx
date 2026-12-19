"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarDays, ChevronRight, Kanban, List, UserRound } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { saveProjectRecord } from "../../app/team/[id]/actions";
import { catalogSearch } from "@/lib/department-navigation";
import { projectStreams, taskKinds, taskPriorities, taskStates } from "@/lib/project-fields";
import type { projectWorkspace } from "@/lib/projects";
import { TeamFilters } from "./team-controls";
import { WorkspaceDialog } from "./workspace-dialog";
import styles from "./project-workspace.module.css";

type Workspace = ReturnType<typeof projectWorkspace>;
type Board = Extract<Workspace, { project: { id: string } }>;
type Task = Board["tasks"][number];
type Labels = Record<string, string>;
const date = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeZone: "UTC" });
const time = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });

function Deadline({ day, today, finished }: { day: string | null; today: string; finished: boolean }) {
  const late = !finished && day && day < today;
  return <span className={styles.meta} data-late={!!late}><CalendarDays size={14} aria-hidden />
    {day ? <time dateTime={day}>{late && "Overdue · "}{date.format(new Date(day))}</time> : "No due date"}</span>;
}

function Progress({ done, total }: { done: number; total: number }) {
  return <div className={styles.progress}><progress aria-label="Tasks complete" value={done} max={total || 1} />
    <span>{total ? `${done} of ${total} done` : "No tasks yet"}</span></div>;
}

function History({ events, labels }: { events: Board["events"]; labels: Labels }) {
  return <details className="team-history"><summary>History · {events.length}</summary>
    <ol>{events.map(event => <li key={event.id}>
      <strong>{event.actor}</strong> {event.kind}{event.status && ` · ${labels[event.status]}`}
      <small>{event.status ? "Assigned to" : "Lead"} {event.owner} · {time.format(new Date(event.at))}</small>
      {event.note && <p className={styles.note}>{event.note}</p>}
    </li>)}</ol>
  </details>;
}

function ChangeForm({ detail, label, makeInput, onSaved, children }: { detail: Workspace; label: string;
  makeInput: (values: Record<string, string>) => unknown; onSaved: (projectId: string) => void; children?: ReactNode }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return <form className="resource-form" onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setError("");
    start(async () => {
      const result = await saveProjectRecord(detail.domain.id, makeInput(values));
      if (result.error !== null) { setError(result.error); return; }
      form.reset();
      form.closest("dialog")?.close();
      onSaved(result.projectId);
    });
  }}>
    <fieldset disabled={pending}>{children}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-primary" type="submit">{pending ? "Saving…" : label}</button>
    </fieldset>
  </form>;
}

function Person({ detail, name, value }: { detail: Workspace; name: "leadId" | "assigneeId"; value: string }) {
  const active = detail.people.some(person => person.id === value);
  return <label>{name === "leadId" ? "Project lead" : "Assignee"}
    <select name={name} defaultValue={active ? value : ""} required>
      {!active && <option value="">Choose a current member</option>}
      {detail.people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select>
  </label>;
}

function PlanDialog({ detail, onSaved }: { detail: Workspace; onSaved: (id: string) => void }) {
  const p = detail.project;
  return <WorkspaceDialog title={p ? "Edit project" : "New project"} primaryTrigger={!p}
    subtitle={`Visible to everyone in ${detail.domain.name}.`}>
    <ChangeForm detail={detail} label={p ? "Save project" : "Create project"} onSaved={onSaved}
      makeInput={values => ({ ...values, targetDate: values.targetDate || null, ...(p ?
        { operation: "edit", projectId: p.id, revision: p.revision } : { operation: "create" }) })}>
      <label>Project name<input name="name" required minLength={2} maxLength={120} defaultValue={p?.name} placeholder="Customer portal launch" /></label>
      <label>Goal<textarea name="goal" rows={3} maxLength={1000} defaultValue={p?.goal} placeholder="What will change for customers or the team?" /></label>
      <div className={styles.pair}><Person detail={detail} name="leadId" value={p?.leadId ?? detail.userId} />
        <label>Target date<input type="date" name="targetDate" defaultValue={p?.targetDate ?? ""} /></label></div>
    </ChangeForm>
  </WorkspaceDialog>;
}

function TaskFields({ detail, item }: { detail: Board; item?: Task }) {
  return <>
    <label>Task title<input name="title" required minLength={2} maxLength={160} defaultValue={item?.title} /></label>
    <label>Details<textarea name="details" rows={2} maxLength={2000} defaultValue={item?.details}
      placeholder="Describe the work and how to tell when it’s done." /></label>
    <div className={styles.pair}>
      <Person detail={detail} name="assigneeId" value={item?.assigneeId ?? detail.userId} />
      <label>Due date<input name="dueDate" type="date" defaultValue={item?.dueDate ?? ""} /></label>
      <label>Workstream<select name="stream" defaultValue={item?.stream ?? "Shared"}>
        {projectStreams.map(stream => <option key={stream}>{stream}</option>)}</select></label>
      <label>Type<select name="kind" defaultValue={item?.kind ?? "Task"}>
        {taskKinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
      <label>Priority<select name="priority" defaultValue={item?.priority ?? "Normal"}>
        {taskPriorities.map(priority => <option key={priority}>{priority}</option>)}</select></label>
    </div>
  </>;
}

function TaskDialog({ detail, item, labels, dismiss, saved }: { detail: Board; item: Task; labels: Labels;
  dismiss: () => void; saved: () => void }) {
  const [revision] = useState(item.revision);
  const [status, setStatus] = useState<string>(item.status);
  const [editing, setEditing] = useState(false);
  const editable = !detail.project.closed && (detail.canPlan || item.assigneeId === detail.userId);
  return <WorkspaceDialog title={item.title} subtitle={`${item.stream} · ${item.kind} · ${item.priority} priority`}
    triggerLabel={null} initiallyOpen onDismiss={dismiss} className={styles.dialog}>
    {!editing && <div className={styles.summary}>
      <div className={styles.row}><strong>{item.assignee}</strong>
        <Deadline day={item.dueDate} today={detail.today} finished={item.status === "done"} /></div>
      {item.details && <p className={styles.note}>{item.details}</p>}
      {item.events[0]?.note && <p className={styles.note}><strong>{item.status === "blocked" ? "Blocker" : "Latest update"}</strong> · {item.events[0].note}</p>}
    </div>}
    {editable ? <ChangeForm detail={detail} label="Save update" onSaved={saved}
      makeInput={({ status, note, ...values }) => ({ operation: "update", projectId: detail.project.id,
        taskId: item.id, revision, status, note,
        ...(editing && { changes: { ...values, dueDate: values.dueDate || null } }) })}>
      {detail.canPlan && <button type="button" className="button button-secondary" aria-expanded={editing}
        onClick={() => setEditing(!editing)}>{editing ? "Cancel task edits" : "Edit task details"}</button>}
      {editing && <TaskFields detail={detail} item={item} />}
      <label>Status<select name="status" value={status} onChange={event => setStatus(event.target.value)}>
        {taskStates.map(value => <option key={value} value={value}>{labels[value]}</option>)}
      </select></label>
      <label>{status === "blocked" ? "What’s blocking this task?" : "Progress note"}
        <textarea name="note" rows={2} maxLength={1000} required={status === "blocked"}
          placeholder={status === "blocked" ? "What do you need to move forward?" : "Share an update with the team"} /></label>
    </ChangeForm> : <p className="muted">{labels[item.status]} · {detail.project.closed ? "Project closed" : "Only the assignee, project lead or admin can update this task."}</p>}
    <History events={item.events} labels={labels} />
  </WorkspaceDialog>;
}

function ProjectBoard({ detail, browseHref, labels }: { detail: Board; browseHref: string; labels: Labels }) {
  const { project, tasks, today, canPlan } = detail;
  const [selected, select] = useState(detail.focusId);
  const [query, search] = useState("");
  const [stream, setStream] = useState("");
  const [filter, setFilter] = useState("all");
  const [list, setList] = useState(false);
  const [message, setMessage] = useState("");
  const matches = catalogSearch(query);
  const late = (t: Task) => t.status !== "done" && t.dueDate && t.dueDate < today;
  const shown = tasks.filter(t => (!stream || stream === t.stream) &&
    (filter === "all" || filter === "mine" && t.assigneeId === detail.userId || filter === "late" && late(t) ||
      filter === "milestones" && t.kind === "Milestone") && matches(t.title, t.assignee, t.kind, t.details, t.priority, labels[t.status]));
  const active = tasks.find(task => task.id === selected);
  const done = tasks.filter(task => task.status === "done").length;
  const reset = () => { search(""); setFilter("all"); setStream(""); };
  const card = (task: Task) => <button key={task.id} className={styles.card} type="button" aria-haspopup="dialog"
    onClick={() => select(task.id)}>
    <span className={styles.tags}><span data-stream={task.stream}>{task.stream}</span>{task.kind}
      {task.priority !== "Normal" && <b data-priority={task.priority}>{task.priority}</b>}</span>
    <span><strong>{task.title}</strong>{task.status === "blocked" && <span className={styles.blocker}>{task.events[0]?.note}</span>}</span>
    {list && <span>{labels[task.status]}</span>}
    <span className={styles.meta}><UserRound size={14} aria-hidden />{task.assignee}</span>
    <Deadline day={task.dueDate} today={today} finished={task.status === "done"} />
  </button>;
  return <>
    <section className={`panel ${styles.plan}`}>
      <div className={styles.row}>
        <Link href={browseHref} className="text-link">← All projects</Link>
        <div className="button-group">
          {canPlan && !project.closed && <PlanDialog key={project.revision} detail={detail} onSaved={() => setMessage("Project saved.")} />}
          {!project.closed && <WorkspaceDialog title="Add task" primaryTrigger subtitle={project.name} className={styles.dialog}>
            <ChangeForm detail={detail} label="Create task" onSaved={() => { reset(); setMessage("Task added."); }}
              makeInput={values => ({ ...values, dueDate: values.dueDate || null, operation: "add", projectId: project.id })}>
              <TaskFields detail={detail} />
            </ChangeForm>
          </WorkspaceDialog>}
        </div>
      </div>
      <h2>{project.name} {Boolean(project.closed) && <span className="team-status">Closed</span>}</h2>
      {project.goal && <p className={styles.note}>{project.goal}</p>}
      <div className={styles.row}>
        <span>Lead · {project.lead}</span><Deadline day={project.targetDate} today={today} finished={!!project.closed} />
        <Progress total={tasks.length} done={done} />
      </div>
      <div className={styles.row}>
        <History events={detail.events} labels={labels} />
        {canPlan && <WorkspaceDialog title={project.closed ? "Reopen project" : "Close project"}>
          {done < tasks.length ? <p>Finish all open tasks before closing the project.</p> :
            <ChangeForm detail={detail} label={project.closed ? "Confirm reopening" : "Confirm closure"}
              makeInput={() => ({ operation: project.closed ? "reopen" : "close", projectId: project.id, revision: project.revision })}
              onSaved={() => setMessage(project.closed ? "Project reopened." : "Project closed.")}>
              <p>{project.closed ? "The team will be able to add and update tasks again." : "The project will be read-only until a lead or admin reopens it."}</p>
            </ChangeForm>}
        </WorkspaceDialog>}
      </div>
    </section>
    {message && <p role="status" className={styles.message}>{message}</p>}
    <div className={styles.row}>
      <TeamFilters labels={{ all: "All tasks", mine: "Assigned to me", milestones: "Milestones", late: "Overdue" }} selected={filter} onSelect={setFilter} />
      <div className={styles.tools}>
        <input type="search" aria-label="Search tasks" placeholder="Search tasks" value={query} onChange={e => search(e.target.value)} />
        <select aria-label="Filter workstream" value={stream} onChange={e => setStream(e.target.value)}>
          <option value="">All workstreams</option>{projectStreams.map(name => <option key={name}>{name}</option>)}
        </select>
        <div className={styles.switcher}><button aria-pressed={!list} onClick={() => setList(false)}><Kanban size={15} />Board</button>
          <button aria-pressed={list} onClick={() => setList(true)}><List size={15} />List</button></div>
      </div>
    </div>
    {!shown.length ? <div className="panel empty">{tasks.length ? <>No matching tasks.<button className="button button-secondary" onClick={reset}>Clear filters</button></> :
      <><h3>No tasks yet</h3>{!project.closed && <p>Use Add task to assign the first task or milestone.</p>}</>}</div> :
      list ? <div className={styles.list}>{shown.map(card)}</div> : <div className={styles.board}>
        {taskStates.map(state => {
          const group = shown.filter(task => task.status === state);
          return <section key={state} data-state={state}><h3>{labels[state]} <span>{group.length}</span></h3>
            {group.map(card)}{!group.length && <small className="muted">No tasks</small>}</section>;
        })}
      </div>}
    {active && <TaskDialog detail={detail} item={active} labels={labels} dismiss={() => select(undefined)}
      saved={() => { select(undefined); setMessage("Task updated."); }} />}
  </>;
}

export function ProjectWorkspace({ detail, browseHref, labels }: { detail: Workspace; browseHref: string; labels: Labels }) {
  const router = useRouter();
  const [query, search] = useState("");
  const href = (id: string) => `${browseHref}&project=${id}`;
  if (detail.project) return <div className={styles.workspace}><ProjectBoard key={detail.focusId} detail={detail} browseHref={browseHref} labels={labels} /></div>;
  const matches = catalogSearch(query);
  const projects = detail.projects.filter(p => matches(p.name, p.lead));
  return <div className={styles.workspace}>
    <div className={styles.row}><h2>Projects · {projects.length}</h2>
      <div className={styles.tools}>{detail.projects.length > 0 && <input type="search" aria-label="Search projects"
        value={query} onChange={e => search(e.target.value)} placeholder="Project or lead" />}
        <PlanDialog detail={detail} onSaved={id => router.push(href(id))} /></div>
    </div>
    {projects.length ? <div className={styles.portfolio}>{projects.map(p => <Link className={styles.project} href={href(p.id)} key={p.id}>
      <span><strong>{p.name}</strong><small>{p.lead} · {p.closed ? "Closed" : "Active"}</small></span>
      <Progress done={p.done} total={p.total} />
      <span className={styles.risks}>{p.blocked > 0 && <span>{p.blocked} blocked</span>}{p.overdue > 0 && <span>{p.overdue} overdue</span>}</span>
      <Deadline day={p.targetDate} today={detail.today} finished={!!p.closed} /><ChevronRight size={18} aria-hidden />
    </Link>)}</div> : <div className="panel empty">{query ? "No matching projects." :
      <><h2>Start your first project</h2><p>Set a goal and a lead, then add business and technical tasks to one board.</p></>}</div>}
  </div>;
}
