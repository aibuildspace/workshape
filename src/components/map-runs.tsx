"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, Check, CircleCheck, Play, Sparkles } from "lucide-react";
import type { checkMapHealth } from "@/lib/map-health";
import type { readMapRun, RunCommand, runSetup } from "@/lib/map-runs";
import { StepResources } from "./process-map-steps";
import styles from "./map-runs.module.css";

type Setup = ReturnType<typeof runSetup>;
type Detail = ReturnType<typeof readMapRun>;
type Findings = Awaited<ReturnType<typeof checkMapHealth>>;
type Command = RunCommand | { action: "health"; mapId: string; revision: number };

function useRunCommand(actorId: string) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const [findings, setFindings] = useState<Findings>();
  const [health, setHealth] = useState(false);
  const execute = (command: Command) => {
    setError("");
    setHealth(command.action === "health");
    start(async () => send(command));
  };
  async function send(command: Command) {
    try {
      const response = await fetch("/api/map-runs", { method: "POST", headers: {
        "Content-Type": "application/json", "x-workshape-actor": actorId,
      }, body: JSON.stringify(command) });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error);
        if (response.status === 409 && command.action === "start") router.refresh();
        return;
      }
      if (command.action === "health") setFindings(result.findings);
      else if (command.action === "start") router.push("/runs/" + result.id);
      else router.refresh();
    } catch { setError("Could not confirm the result. Your entries are still here. Try again."); }
  }
  const alert = error && <div className="notice error" role="alert">{error}</div>;
  return { busy, checking: busy && health, findings, execute, healthError: health && alert, error: !health && alert };
}

function People({ people, candidates = [] }: { people: Setup["people"]; candidates?: string[] }) {
  const options = (list: Setup["people"]) => list.map(p => <option key={p.id} value={p.id}>{p.name}</option>);
  const matches = new Set(candidates);
  return <><option value="">Choose a person</option>
    {matches.size > 1 ? <>
      <optgroup label="Matching people">{options(people.filter(p => matches.has(p.id)))}</optgroup>
      {matches.size < people.length && <optgroup label="Other people">{options(people.filter(p => !matches.has(p.id)))}</optgroup>}
    </> : options(people)}
  </>;
}

export function RunSetup({ data, ai }: { data: Setup; ai: boolean }) {
  const { mapId, revision, steps, enabled, blockers, warnings, actorId } = data;
  const editor = `/modules/${data.domainId}/maps/${mapId}`;
  const { busy, checking, findings, execute, healthError, error } = useRunCommand(actorId);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const requestId = useRef("");
  const work = steps.filter(s => s.kind === "action" || s.kind === "decision");
  // Suggestions can arrive after the owner enables this revision in place.
  // Keep manual edits, including explicit clears, separate from the suggestions.
  function selection(step: Setup["steps"][number]) {
    if (Object.hasOwn(overrides, step.id)) {
      const user = overrides[step.id];
      return { user: data.people.some(p => p.id === user) ? user : "" };
    }
    const candidates = step.match?.candidates;
    return candidates?.length === 1 ? { user: candidates[0], automatic: true as const } : { user: "" };
  }
  const assignments = work.map(s => ({ step: s.id, ...selection(s) }));
  const unfilled = assignments.filter(a => !a.user);
  const automatic = assignments.filter(a => a.automatic).length;
  const link = (id: string) => <Link className="text-link" href={editor + "?step=" + id}>{steps.find(s => s.id === id)?.label}</Link>;
  return <div className={styles.setup}><div className={styles.page}>
    <div className={styles.row}>
      <Link className={styles.back} href={editor}><ArrowLeft /> Back to map</Link>
      {data.runs.length > 0 && <a className="text-link" href="#your-runs">Your runs ({data.runs.length})</a>}
    </div>
    <header><p>{data.department} · Revision {revision}</p><h1>{data.name}</h1>{data.purpose && <p>{data.purpose}</p>}</header>
    <div className={styles.columns}>
      <div className={styles.stack}>
        <section className={styles.card} aria-label="Health check">
          <div className={styles.row}><h2>Health check</h2>
            {ai && steps.length > 0 && <button className="button button-secondary" disabled={busy}
              onClick={() => execute({ action: "health", mapId, revision })}><Sparkles size={16} />
              {checking ? "Checking…" : "Check with AI"}</button>}</div>
          {blockers.length ? <><strong>Fix before enabling runs</strong>
            <ul>{blockers.map((issue, i) => <li key={i}>{issue}</li>)}</ul>
            <Link className="text-link" href={editor}>Edit map and open Review →</Link></> :
            <p className={styles.good}><CircleCheck size={17} /> Start, paths and outcomes checked</p>}
          {warnings.length > 0 && <details><summary>{warnings.length} {warnings.length === 1 ? "item" : "items"} to review</summary>
            <ul>{warnings.map((w,i) => <li key={i}>{link(w.step)} · {w.message}</li>)}</ul></details>}
          {ai ? <p>Optional AI review checks owners, approvals, controls, resources and exceptions. It shares the saved map and resource names with the provider.</p> :
            <p>AI review is unavailable. You can still review the steps and paths below.</p>}
          {healthError}
          {findings && <div className={styles.advice} aria-live="polite"><h3>AI suggestions</h3>
            {!findings.length && <p>No additional concerns identified.</p>}
            {findings.map((f,i) => <div key={i}><strong>{f.category}</strong> · {link(f.step)}
              <p>{f.concern} {f.suggestion}</p></div>)}</div>}
        </section>
        <section className={styles.card} aria-label="Process runs">
          <div className={styles.row}><h2>{enabled ? "Start a run" : "Review for execution"}</h2><span className={styles.badge}>{work.length} {work.length === 1 ? "task" : "tasks"}</span></div>
          <p>Each action or decision goes to one person in Work. Decisions follow one selected path. Linked tools and forms stay manual.</p>
          {enabled && <p>Enabled by {enabled.name} · Revision {revision}</p>}
          <form className={styles.stack} onSubmit={event => {
            event.preventDefault();
            if (!enabled) return execute({ action: "enable", mapId, revision });
            requestId.current ||= crypto.randomUUID();
            execute({ action: "start", mapId, revision, requestId: requestId.current,
              title: String(new FormData(event.currentTarget).get("title")),
              assignments });
          }}>
            {enabled && <>
              <label>Run name<input name="title" placeholder="Who or what is this run for?" required minLength={2} maxLength={120} /></label>
              <div className={styles.row}>
                <h3>Assignments</h3>
                {unfilled.length > 0 && <button type="button" className="button button-text" disabled={busy}
                  onClick={() => setOverrides({ ...overrides, ...Object.fromEntries(unfilled.map(a => [a.step, actorId])) })}>
                  Assign unfilled steps to me</button>}
              </div>
              <div className={styles.summary} role="status">
                <strong>{automatic} matched automatically · {unfilled.length ? unfilled.length + " to assign" : "All assigned"}</strong>
                <small>Review the matches before starting. You can change any selection.</small>
              </div>
            </>}
            <ol className={styles.steps}>{steps.map((s,i) => <li key={s.id}>
              <span>{i+1}</span><div><strong>{s.label}</strong>
                <small>{s.kind}{s.owner && " · " + s.owner}</small>
                {s.detail && <p>{s.detail}</p>}
                {s.paths.map(path => <p key={path.index}>{path.label} → {path.next}</p>)}
                {enabled && s.match && <>
                  <select aria-label={"Assign " + s.label} aria-describedby={"match-" + s.id} required value={selection(s).user} disabled={busy}
                    onChange={e => setOverrides({ ...overrides, [s.id]: e.target.value })}>
                    <People people={data.people} candidates={s.match.candidates} />
                  </select>
                  <small id={"match-" + s.id} className={styles.match}>
                    {selection(s).automatic ? "Matched · " + s.match.reason : selection(s).user ? "Selected manually" : s.match.reason}
                    {Object.hasOwn(overrides, s.id) && s.match.candidates.length === 1 &&
                      <button type="button" className="button button-text" disabled={busy}
                        aria-label={"Restore match for " + s.label} onClick={() => {
                          const next = { ...overrides };
                          delete next[s.id];
                          setOverrides(next);
                        }}>Restore match</button>}
                  </small>
                </>}
              </div></li>)}</ol>
            {enabled ? <><p>The starter and assigned people can see the run and shared notes while they have department access.</p>
              <button className="button button-primary" disabled={busy}><Play size={15} /> Start run</button></> :
              data.canEnable ? <>{!blockers.length && <>
                <label className={styles.confirm}><input type="checkbox" required /> I reviewed this revision and its paths. Department members may start runs and assign tasks.</label>
                <button className="button button-primary" disabled={busy}>Enable runs for revision {revision}</button></>}</> :
                <p>A function owner must review and enable this revision before you can start a run.</p>}
          </form>
          {error}
        </section>
      </div>
      <aside id="your-runs" className={styles.card}><h2>Your runs</h2>
        {!data.runs.length && <p>Runs you start or take part in will appear here.</p>}
        {data.runs.map(run => <Link className={styles.run} key={run.id} href={"/runs/" + run.id}>
          <span><strong>{run.title}</strong><small>{run.done ? "Completed" : run.mine ? "Your turn" : run.person} · {run.step}</small>
            <small>Revision {run.revision} · {run.updated.slice(0,10)}</small></span><ArrowRight size={16} /></Link>)}
      </aside>
    </div>
  </div></div>;
}

export function RunDetail({ data, actorId, back }: { data: Detail; actorId: string; back?: { href: string; label: string } }) {
  const { busy, execute, error } = useRunCommand(actorId);
  const { steps, events, done, sequence, id: runId } = data;
  const active = steps.find(s => s.id === data.step)!;
  const visited = new Set(events.map(e => e.step));
  const runs = "/maps/" + data.mapId + "/runs";
  const count = events.filter(e => e.action.startsWith("Completed")).length;
  const linear = !steps.some(s => s.kind === "decision");
  const total = steps.filter(s => s.kind === "action").length;
  return <div className={styles.page}>
    <Link className={styles.back} href={back?.href ?? runs}><ArrowLeft /> {back?.label ?? "All my runs for this map"}</Link>
    <header><p>{data.name} · Revision {data.revision}</p><h1>{data.title}</h1>
      <p>{done ? "Completed" : "In progress"} · {count}{linear && " of " + total} {linear ? total === 1 ? "task" : "tasks" : count === 1 ? "task" : "tasks"} completed</p>
      {linear && <progress aria-label="Tasks completed" value={count} max={total} />}</header>
    <div className={styles.columns}>
      <div className={styles.stack}>
        <section className={styles.card}>
          <span className={styles.badge}>{done ? "Outcome" : data.mine ? "Your turn" : "Current step"}</span>
          <h2>{active.label}</h2>
          {active.person && <strong>{active.person}{active.owner && " · " + active.owner}</strong>}
          {active.detail && <p>{active.detail}</p>}
          <StepResources label={active.label} links={data.resources} />
          {data.blocked && <p>The assignee no longer has department access. The run starter can assign a replacement.</p>}
          {data.substitutes.length > 0 && <form className={styles.stack} onSubmit={e => {
            e.preventDefault();
            execute({ action: "replace", runId, sequence, user: String(new FormData(e.currentTarget).get("person")) });
          }}><label>New assignee<select required name="person"><People people={data.substitutes} /></select></label>
            <button className="button button-primary" disabled={busy}>Reassign step</button></form>}
          {data.mine && <form className={styles.stack} onSubmit={e => {
            e.preventDefault();
            const values = new FormData(e.currentTarget);
            execute({ action: "complete", runId, sequence, path: Number(values.get("path")), note: String(values.get("note")) });
          }}>
            {active.kind === "decision" ? <label>Outcome<select name="path" required defaultValue="">
              <option value="">Choose a path</option>{active.paths.map(p => <option key={p.index} value={p.index}>{p.label} → {p.next}</option>)}
            </select></label> : <><input type="hidden" name="path" value={active.paths[0].index} /><p>Next · {active.paths[0].next}</p></>}
            <label>Shared note (optional)<textarea rows={2} name="note" maxLength={500} /></label>
            <button className="button button-primary" disabled={busy}><Check size={17} /> {active.kind === "decision" ? "Record decision" : "Complete step"}</button>
          </form>}
          {error}
          {done && <Link className="text-link" href={runs}>View runs →</Link>}
        </section>
        <section className={styles.card}><h2>History</h2>
          {[...events].reverse().map((event,i) => <div key={events.length-i} className={styles.event}>
            <strong>{steps.find(s => s.id === event.step)?.label} · {event.action}</strong>
            <small>{event.actor} · {event.at.slice(0,16).replace("T"," ")} UTC</small>
            {event.note && <p>{event.note}</p>}</div>)}
        </section>
      </div>
      <aside className={styles.card}><h2>Process steps</h2>
        <ol className={styles.steps}>{steps.map((step,i) => {
          const here = active.id === step.id;
          const finished = visited.has(step.id) || (here && done);
          return <li key={step.id} aria-current={here ? "step" : undefined}>
            <span>{finished && (!here || done) ? <Check size={16} /> : i+1}</span><div>
              <strong>{step.label}</strong><small>{here && !done ? "Current" : finished ? "Done" : done ? "Skipped" : linear ? "Pending" : "Possible path"}
                {step.person && " · " + step.person}</small></div>
          </li>;
        })}</ol>
      </aside>
    </div>
  </div>;
}
