"use client";

import { useState } from "react";

const savedDate = new Intl.DateTimeFormat("en-AU", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney", hourCycle: "h23",
});

type Report = { model: string; check: string; passed: boolean };
type AccessRow = { role: string; scope: string; canCreate: boolean; canWrite: boolean;
  editableColumns: string[]; maskedColumns: string[] };
type PolicyPreview = Array<{ model: string; roles: AccessRow[] }>;
type State = { yaml: string; fileYaml: string | null; fileHash: string; fileChanged: boolean;
  revision: number; updatedAt: string | null; policyPreview: PolicyPreview;
  lastRun: { revision: number; passed: boolean; report: Report[]; createdAt: string } | null;
  lastBuild: { revision: number; status: "passed" | "failed" | "unavailable" | "blocked";
    message: string; resources: Array<{ name: string; status: string }>; createdAt: string } | null };

export function DbtConfigEditor({ initial, aiAvailable }: { initial: State; aiAvailable: boolean }) {
  const [saved, setSaved] = useState(initial);
  const [yaml, setYaml] = useState(initial.fileYaml ?? initial.yaml);
  const [instruction, setInstruction] = useState("");
  const [summary, setSummary] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [review, setReview] = useState<{ yaml: string; policyPreview: PolicyPreview; checks: Report[] } | null>(null);
  const dirty = yaml !== saved.yaml || saved.fileChanged;
  const reviewed = review?.yaml === yaml;
  const shownPolicy = reviewed ? review.policyPreview : saved.policyPreview;
  const previous = new Map(saved.policyPreview.flatMap((item) => item.roles.map((row) => [`${item.model}:${row.role}`, row] as const)));
  const proposed = new Map((reviewed ? review.policyPreview : []).flatMap((item) =>
    item.roles.map((row) => [`${item.model}:${row.role}`, row] as const)));
  const changes = reviewed ? [...new Set([...previous.keys(), ...proposed.keys()])].flatMap((key) => {
    const before = previous.get(key);
    const row = proposed.get(key);
    const from = before ? `${before.scope}; create ${before.canCreate ? "yes" : "no"}; edit ${before.editableColumns.join(", ") || "none"}; mask ${before.maskedColumns.join(", ") || "none"}` : "no prior policy";
    const to = row ? `${row.scope}; create ${row.canCreate ? "yes" : "no"}; edit ${row.editableColumns.join(", ") || "none"}; mask ${row.maskedColumns.join(", ") || "none"}` : "removed";
    const [model, role] = key.split(":");
    return from === to ? [] : [`${model} · ${role.replaceAll("_", " ")}: ${from} → ${to}`];
  }) : [];

  async function previewPolicy(candidate: string) {
    const response = await fetch("/api/admin/dbt-config", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "preview", yaml: candidate }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not review access rules.");
    setReview({ yaml: candidate, policyPreview: result.policyPreview, checks: result.checks });
  }

  async function action(kind: "save" | "run" | "suggest" | "build" | "preview") {
    if (pending) return;
    setPending(kind); setError(""); setMessage("");
    try {
      if (kind === "preview") {
        await previewPolicy(yaml);
        setMessage("Access review ready. Check the changes before saving.");
        return;
      }
      const url = kind === "suggest" ? "/api/admin/dbt-config/suggest" : "/api/admin/dbt-config";
      const payload = kind === "save" ? { action: "save", yaml, revision: saved.revision, fileHash: saved.fileHash } :
        kind === "run" || kind === "build" ? { action: kind } :
          { instruction, revision: saved.revision, scope: "model" };
      const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "The request failed."); return; }
      if (kind === "save") {
        const next = await fetch("/api/admin/dbt-config", { cache: "no-store" });
        const current = await next.json();
        if (!next.ok) { setError(current.error ?? "Saved, but could not reload."); return; }
        setSaved(current); setYaml(current.yaml); setReview(null); setSummary(""); setMessage(`Saved revision ${current.revision}.`);
      } else if (kind === "run") {
        setSaved((current) => ({ ...current, lastRun: { ...result, createdAt: new Date().toISOString() } }));
        setMessage(result.passed ? "Policy checks passed." : "Policy checks found issues.");
      } else if (kind === "build") {
        setSaved((current) => ({ ...current, lastBuild: result }));
        setMessage(result.message);
      } else {
        if (result.question) {
          setSummary(`${result.summary} Question: ${result.question}`);
          setMessage("AI needs a detail before drafting the schema.");
          return;
        }
        setYaml(result.yaml); setSummary(result.summary);
        await previewPolicy(result.yaml);
        setMessage("AI draft ready. Review the YAML before saving.");
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Could not complete the request. Try again."); }
    finally { setPending(""); }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([saved.yaml], { type: "application/x-yaml" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "schema.yml"; anchor.click();
    URL.revokeObjectURL(url);
  }

  return <div className="admin-table-layout">
    <section className="panel content-panel"><div className="admin-table-toolbar"><div><h2>models/schema.yml</h2>
      <p className="muted">Revision {saved.revision}{saved.updatedAt && <> · Saved <time dateTime={saved.updatedAt}>{savedDate.format(new Date(saved.updatedAt))}</time></>}</p></div>
      <button type="button" className="button button-secondary" onClick={download}>Download saved YAML</button></div>
      {saved.fileChanged && <p className="notice">The project file changed outside Workshape. Review its contents and save to record a new revision.</p>}
      <label className="admin-yaml-label" htmlFor="dbt-yaml">YAML</label>
      <textarea id="dbt-yaml" className="admin-yaml-editor" value={yaml} spellCheck={false}
        onChange={(event) => setYaml(event.target.value)} aria-describedby="dbt-yaml-help" disabled={!!pending} />
      <p id="dbt-yaml-help" className="field-hint">Supported tests: <code>not_null</code> and <code>unique</code>. To edit an individual table’s policy, open Table permissions.</p>
      <div className="admin-table-actions"><button className="button button-secondary" disabled={!dirty || !!pending} onClick={() => action("preview")}>{pending === "preview" ? "Reviewing…" : "Review access"}</button>
        <button className="button button-primary" disabled={!dirty || !reviewed || review.checks.some((item) => !item.passed) || !!pending}
        onClick={() => action("save")}>{pending === "save" ? "Saving…" : "Save reviewed YAML"}</button>
        <button className="button button-secondary" disabled={!dirty || !!pending} onClick={() => { setYaml(saved.fileYaml ?? saved.yaml); setReview(null); setSummary(""); setError(""); setMessage(""); }}>Discard edits</button></div>
      {dirty && !reviewed && <p className="field-hint">Review access to enable saving this draft.</p>}
    </section>
    <div className="admin-table-aside"><section className="panel content-panel"><h2>Permissions</h2>
      <p className="muted">{reviewed ? "Proposed access. Changes take effect only after save." : "Current saved access."} Row scope, editable cells, and masked values are enforced by the table server operations.</p>
      {changes.length > 0 && <div className="admin-policy-changes"><strong>Changes to review</strong><ul>{changes.map((change) => <li key={change}>{change}</li>)}</ul></div>}
      {reviewed && !changes.length && <p className="field-hint">No effective access changes.</p>}
      {reviewed && review.checks.some((item) => !item.passed) && <p className="notice error">Access checks found issues. Review the policy before saving.</p>}
      {shownPolicy.map((item) => <div className="admin-policy-model" key={item.model}><h3>{item.model}</h3>
        <div className="admin-policy-scroll" role="region" aria-label={`${item.model} access by role`} tabIndex={0}><table><thead><tr><th>Role</th><th>Rows</th><th>Add row</th><th>Edit</th></tr></thead><tbody>
          {item.roles.map((row) => <tr key={row.role}><th scope="row">{row.role === "hr" ? "HR" : row.role.replaceAll("_", " ")}
            {row.maskedColumns.length > 0 && <small>Masked: {row.maskedColumns.join(", ")}</small>}</th><td>{row.scope}</td>
            <td>{row.canCreate ? "Yes" : "—"}</td><td>{row.editableColumns.join(", ") || "—"}</td></tr>)}
        </tbody></table></div></div>)}
    </section><section className="panel content-panel"><h2>AI schema draft</h2>
      <p className="muted">Describe changes to model metadata and tests. Existing policies are preserved.</p>
      <label className="admin-yaml-label" htmlFor="dbt-instruction">What should change?</label>
      <textarea id="dbt-instruction" className="admin-instruction" value={instruction} maxLength={2000}
        onChange={(event) => setInstruction(event.target.value)}
        placeholder="Add a model for…" />
      <button className="button button-secondary" disabled={!aiAvailable || instruction.trim().length < 10 || !!pending || dirty}
        onClick={() => action("suggest")}>{pending === "suggest" ? "Drafting…" : "Suggest YAML"}</button>
      {!aiAvailable && <p className="field-hint">Add an API key in Administration to enable suggestions.</p>}
      {dirty && <p className="field-hint">Save or discard the current edits before asking AI for a new draft.</p>}
      {summary && <p className="notice">AI summary: {summary}</p>}</section>
      <section className="panel content-panel"><h2>Policy checks</h2>
        <p className="muted">Check the saved access metadata, then build the local dbt project with synthetic DuckDB data. Neither action applies warehouse access controls.</p>
        <div className="admin-table-actions"><button className="button button-secondary" disabled={!!pending || dirty} onClick={() => action("run")}>{pending === "run" ? "Checking…" : "Check access rules"}</button>
          <button className="button button-secondary" disabled={!!pending || dirty} onClick={() => action("build")}>{pending === "build" ? "Running dbt…" : "Run dbt build"}</button></div>
        {dirty && <p className="field-hint">Save or discard edits before running checks.</p>}
        {saved.lastRun && <div className="admin-check-report"><p className="field-hint">Revision {saved.lastRun.revision} · {saved.lastRun.revision !== saved.revision ? "Outdated — rerun checks" : saved.lastRun.passed ? "Passed" : "Needs attention"}</p>
          <ul>{saved.lastRun.report.map((item, index) => <li key={`${item.model}-${index}`} className={item.passed ? "" : "admin-check-failed"}>
            <span>{item.passed ? "✓" : "!"}</span> {item.model}: {item.check}</li>)}</ul></div>}
        {saved.lastBuild && <div className="admin-check-report"><p className="field-hint">dbt revision {saved.lastBuild.revision} · {saved.lastBuild.revision !== saved.revision ? "Outdated" : saved.lastBuild.status}</p>
          <p className="muted">{saved.lastBuild.message}</p>
          <ul>{saved.lastBuild.resources.map((item, index) => <li key={`${item.name}-${index}`} className={["success", "pass"].includes(item.status) ? "" : "admin-check-failed"}>
            <span>{["success", "pass"].includes(item.status) ? "✓" : "!"}</span> {item.name}: {item.status}</li>)}</ul></div>}
      </section>
    </div>
    {(error || message) && <p className={`notice ${error ? "error" : "success"}`} role={error ? "alert" : "status"}>{error || message}</p>}
  </div>;
}
