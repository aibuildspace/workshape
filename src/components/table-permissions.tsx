"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { roleLabel } from "@/lib/account-display";
import type { Role } from "@/lib/accounts";
import type { tablePermissions } from "@/lib/dbt-config";
import type { inspectTableAccess } from "@/lib/dbt-tables";

type Permissions = ReturnType<typeof tablePermissions>;
type Policy = NonNullable<Permissions["selected"]>;
type RoleAccess = Policy["roles"][number];
type Person = { id: string; name: string; role: Role };
type PolicyResponse = { proposed: Policy; saved?: never } | { saved: Permissions; proposed?: never };
type Inspection = Awaited<ReturnType<typeof inspectTableAccess>>;

function accessText(access: RoleAccess) {
  if (access.scope === "none") return "No access";
  const rows = access.rowColumn ? `rows where ${access.rowColumn} matches the account ID` : "all rows";
  return `Read ${rows}. Insert ${access.canCreate ? "one own row" : "denied"}. Update ${access.editableColumns.join(", ") || "denied"}. Masked ${access.maskedColumns.join(", ") || "none"}.`;
}

function inspectionRows(access: Inspection["current"]) {
  const insert = {
    denied: "Denied",
    eligible: "Allowed if the account has no row",
    "row-exists": "Already has its own row",
    allowed: "Can add one own row",
  }[access.insert];
  return [
    { label: "Read rule", value: !access.canRead ? "Denied" : access.rowColumn ? `${access.rowColumn} matches account ID` : "All rows" },
    { label: "Visible rows", value: access.visibleRows === null ? "Unavailable" : access.visibleRows.toLocaleString("en-AU") },
    { label: "Masked columns", value: !access.canRead ? "No read access" : access.maskedColumns.join(", ") || "None" },
    { label: "Insert", value: insert },
    { label: "Update columns", value: access.editableColumns.join(", ") || "Denied" },
  ];
}

function AccountPolicyPreview({ permissions, model, people, proposedYaml, dirty }: {
  permissions: Permissions; model: string; people: Person[]; proposedYaml?: string; dirty: boolean;
}) {
  const [subjectId, setSubjectId] = useState("");
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState<{ key: string; inspection?: Inspection; error?: string }>();
  const request = subjectId && !permissions.fileChanged ? JSON.stringify({
    action: "inspect", model, subjectId, revision: permissions.revision, fileHash: permissions.fileHash, yaml: proposedYaml,
  }) : "";
  const key = `${retry}:${request}`;
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    async function inspect() {
      try {
        const result = await fetch("/api/admin/table-policy", { method: "POST", signal: controller.signal,
          headers: { "Content-Type": "application/json" }, body: request });
        const data = await result.json();
        if (controller.signal.aborted) return;
        if (!result.ok) setResponse({ key, error: data.error ?? "Account access is unavailable." });
        else setResponse({ key, inspection: data });
      } catch {
        if (!controller.signal.aborted) setResponse({ key, error: "Could not check this account’s access." });
      }
    }
    void inspect();
    return () => controller.abort();
  }, [request, key]);

  const shown = response?.key === key ? response : undefined;
  const inspection = shown?.inspection;
  const current = inspection && inspectionRows(inspection.current);
  const proposed = inspection?.proposed && inspectionRows(inspection.proposed);
  return <div className="permissions-person" id="account-policy-preview" tabIndex={-1}>
    <h3>Account access preview</h3>
    <label htmlFor="policy-person">Check access for a person</label>
    <select id="policy-person" value={subjectId} disabled={permissions.fileChanged} onChange={(event) => setSubjectId(event.target.value)}>
      <option value="">Choose an account</option>
      {people.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {roleLabel[entry.role]}</option>)}
    </select>
    {request && !shown && <p className="muted" role="status">Checking account access…</p>}
    {shown?.error && <div className="button-group permissions-preview-error">
      <p className="form-error" role="alert">{shown.error}</p>
      <button className="button button-secondary" type="button" onClick={() => setRetry(retry + 1)}>Retry</button>
    </div>}
    {inspection && current && <>
      <p className="muted">{inspection.account.name} · {roleLabel[inspection.account.role]} · Revision {inspection.revision}</p>
      {dirty && !proposedYaml && <p className="muted">Review the YAML changes to compare the draft for this account.</p>}
      {inspection.rowCheck === "not-built" && <p className="muted">
        Run dbt build in <Link className="text-link" href="/admin/tables">Table configuration</Link> to check the visible row count and existing row.
      </p>}
      {inspection.rowCheck === "unavailable" && <p className="muted">Local row counts are temporarily unavailable. The policy rules are shown below.</p>}
      <div className="admin-policy-scroll" role="region" aria-label="Account access comparison" tabIndex={0}>
        <table className="permissions-account-comparison" aria-label={proposed ? "Current and proposed account access" : "Current account access"}>
          <thead><tr><th scope="col">Access</th><th scope="col">Current</th>{proposed && <th scope="col">Proposed</th>}</tr></thead>
          <tbody>{current.map(({ label, value }, index) => <tr key={label} data-changed={Boolean(proposed && proposed[index].value !== value)}>
            <th scope="row">{label}</th><td>{value}</td>{proposed && <td>{proposed[index].value}
              {proposed[index].value !== value && <small>Changed</small>}</td>}
          </tr>)}</tbody>
        </table>
      </div>
    </>}
  </div>;
}

export function TablePermissions({ initial, people, aiAvailable }: { initial: Permissions; people: Person[]; aiAvailable: boolean }) {
  const [permissions, setPermissions] = useState(initial);
  const [yaml, setYaml] = useState(initial.selected?.yaml ?? "");
  const [review, setReview] = useState<{ input: string; policy: Policy } | null>(null);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const selected = permissions.selected;
  if (!selected) return <div className="panel content-panel"><h2>No configured tables</h2>
    <p><Link className="text-link" href="/admin/tables">Open table configuration</Link> to add a model.</p>
  </div>;

  const base = selected;
  const proposal = review?.input === yaml ? review.policy : null;
  const shown = proposal ?? base;
  const dirty = yaml !== base.yaml;
  const changes = proposal ? proposal.roles.flatMap((access) => {
    const previous = base.roles.find((entry) => entry.role === access.role);
    return previous && accessText(previous) !== accessText(access) ? [{ before: previous, after: access }] : [];
  }) : [];
  const disabled = busy || permissions.fileChanged;

  async function submit(action: "preview" | "save" | "grant" | "restore", extra?: {
    grant?: { role: Role; column: string; allowed: boolean }; previousRevision?: number;
  }, source = yaml): Promise<PolicyResponse> {
    const response = await fetch("/api/admin/table-policy", { method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, model: base.model, yaml: source, revision: permissions.revision, fileHash: permissions.fileHash, ...extra }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Table permissions are unavailable.");
    return result;
  }

  async function run(operation: () => Promise<void>) {
    setBusy(true); setNotice(""); setError("");
    try { await operation(); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not complete the request."); }
    finally { setBusy(false); }
  }

  function showProposal(policy: Policy) {
    setYaml(policy.yaml);
    setReview({ input: policy.yaml, policy });
    setNotice("Review the proposed access before applying the policy.");
  }

  return <>
    <div className="permissions-toolbar">
      {permissions.models.length > 1 ? <div><label htmlFor="permission-table">Table</label>
        <form action="/admin/permissions">
          <select id="permission-table" name="model" defaultValue={base.model} disabled={busy}>
            {permissions.models.map((model) => <option key={model}>{model}</option>)}
          </select>
          <button className="button button-secondary" type="submit" disabled={busy || dirty}>Open table</button>
        </form>
      </div> : <p>Table · <code>{base.model}</code></p>}
      <Link className="text-link" href="/admin/tables">Schema & data tests <span aria-hidden="true">→</span></Link>
    </div>
    {permissions.fileChanged && <p className="notice">The project YAML changed on disk. <Link className="text-link" href="/admin/tables">Review the schema change</Link> before editing policies.</p>}
    {(notice || error) && <p className={`notice ${error ? "error" : "success"} permissions-feedback`} role={error ? "alert" : "status"}>{error || notice}</p>}
    <div className="permissions-grid">
      <section className="panel content-panel permissions-policy" aria-labelledby="policy-heading">
        <div className="admin-table-toolbar"><div><h2 id="policy-heading">Policy YAML</h2>
          <p className="muted"><code>{base.model}</code> · Revision {permissions.revision}</p></div>
          <a className="text-link" href="#effective-table-access">Effective access ↓</a></div>
        <label className="sr-only" htmlFor="policy-yaml">Policy YAML for {base.model}</label>
        <textarea id="policy-yaml" className="admin-yaml-editor" rows={16} wrap="off" spellCheck={false} value={yaml}
          onChange={(event) => { setYaml(event.target.value); setNotice(""); setError(""); }}
          disabled={disabled} aria-describedby="policy-syntax" />
        <details className="permissions-syntax" id="policy-syntax"><summary>Supported policy syntax</summary>
          <dl>
            <dt><code>read_roles</code></dt><dd>Roles that can select rows from this table.</dd>
            <dt><code>row_filter</code></dt><dd>Match a configured <code>column</code> to <code>actor_id</code> for the listed <code>roles</code>. Employee and manager read grants require a row filter.</dd>
            <dt><code>masks</code></dt><dd>Set a column to a masked value except for its <code>clear_roles</code>.</dd>
            <dt><code>insert_roles</code></dt><dd>Allow these roles to insert one own fixture row. Use <code>[]</code> to deny inserts. If omitted, eligible <code>write_roles</code> can insert as in earlier policies.</dd>
            <dt><code>write_roles</code> and <code>edit_columns</code></dt><dd>Allow eligible roles to update granted fixture columns. Masked columns are read-only.</dd>
          </dl>
          <p className="muted">Columns on this model: {base.columns.join(", ")}.</p>
        </details>
        <div className="admin-table-actions">
          <button className="button button-secondary" type="button" disabled={disabled || !dirty}
            onClick={() => run(async () => {
              const result = await submit("preview");
              if (result.proposed) { setReview({ input: yaml, policy: result.proposed }); setNotice("Review the proposed access before applying the policy."); }
            })}>Review changes</button>
          <button className="button button-primary" type="button" disabled={disabled || !dirty || !proposal}
            onClick={() => run(async () => {
              const result = await submit("save");
              if (result.saved?.selected) {
                setPermissions(result.saved); setYaml(result.saved.selected.yaml); setReview(null);
                setNotice(`Applied policy in revision ${result.saved.revision}.`);
              }
            })}>Apply reviewed policy</button>
          <button className="button button-text" type="button" disabled={disabled || !dirty}
            onClick={() => { setYaml(base.yaml); setReview(null); setError(""); setNotice(""); }}>Discard draft</button>
          <a className="button button-text" href="#account-policy-preview">Compare by account</a>
        </div>
      </section>
      <section className="panel content-panel permissions-effective" id="effective-table-access" aria-labelledby="effective-table-heading">
        <h2 id="effective-table-heading">{proposal && dirty ? "Proposed access" : "Effective access"}</h2>
        <p className="muted">Workshape enforces these grants when it serves table data. Delete and export grants are unavailable for the local tables.</p>
        <div className="admin-policy-scroll" role="region" aria-label="Table access by role" tabIndex={0}><table><thead><tr>
          <th scope="col">Workspace role</th><th scope="col">Read rows</th><th scope="col">Insert</th><th scope="col">Update columns</th>
        </tr></thead><tbody>{shown.roles.map((access) => <tr key={access.role}>
          <th scope="row">{roleLabel[access.role]}{access.maskedColumns.length > 0 && <small>Masked · {access.maskedColumns.join(", ")}</small>}</th>
          <td>{access.scope === "none" ? "Denied" : access.rowColumn ? <><span>Matching rows</span><small><code>{access.rowColumn}</code> = account ID</small></> : "All rows"}</td>
          <td>{access.canCreate ? "Own row" : "Denied"}</td>
          <td>{base.model === "policy_fixture" && access.canWrite ? <div className="admin-grant-options">
            {base.columns.filter((column) => column === "answer" || column === "notes").map((column) => <label key={column}>
              <input type="checkbox" checked={access.editableColumns.includes(column)}
                aria-label={`${roleLabel[access.role]} can edit ${column}`}
                disabled={disabled || (dirty && !proposal) || access.maskedColumns.includes(column)}
                onChange={(event) => {
                  const allowed = event.target.checked;
                  void run(async () => {
                    const result = await submit("grant", { grant: { column, role: access.role, allowed } });
                    if (result.proposed) showProposal(result.proposed);
                  });
                }} />{column}</label>)}
          </div> : access.editableColumns.join(", ") || "Denied"}</td>
        </tr>)}</tbody></table></div>
        {proposal && dirty && <div className="admin-policy-changes">
          <h3>Access changes</h3>
          {changes.length ? <ul>{changes.map(({ before, after }) => <li key={after.role}>
            <strong>{roleLabel[after.role]}</strong><small>Current · {accessText(before)}</small>
            <small>Proposed · {accessText(after)}</small>
          </li>)}</ul> : <p>No effective access changes.</p>}
        </div>}
        <AccountPolicyPreview model={base.model} permissions={permissions} people={people}
          proposedYaml={dirty ? proposal?.yaml : undefined} dirty={dirty} />
      </section>
      <section className="panel content-panel" aria-labelledby="policy-history">
        <h2 id="policy-history">Revision history</h2>
        <p className="muted">Review this table’s policy from a previous schema revision.</p>
        {permissions.history.length ? <ul className="admin-permission-list">{permissions.history.map((version) => <li key={version.revision}>
          <span><strong>Revision {version.revision}{version.revision === permissions.revision ? " · Current" : ""}</strong>
            <small><time dateTime={version.savedAt}>{version.savedAt.slice(0, 10)}</time> · {version.savedBy ?? "Former account"}</small></span>
          {version.revision !== permissions.revision && <button className="button button-secondary" type="button" disabled={disabled || dirty}
            onClick={() => run(async () => {
              const result = await submit("restore", { previousRevision: version.revision });
              if (result.proposed) showProposal(result.proposed);
            })}>Review policy</button>}
        </li>)}</ul> : <p className="permissions-empty muted">No saved revisions yet.</p>}
      </section>
      <section className="panel content-panel" aria-labelledby="policy-ai">
        <h2 id="policy-ai">Draft with AI</h2>
        <p className="muted">Describe a change to {base.model}. Apply it after reviewing the resulting policy.</p>
        <label className="sr-only" htmlFor="policy-instruction">Describe a permission change</label>
        <textarea id="policy-instruction" rows={3} maxLength={2000} value={instruction}
          placeholder="For example, let HR read all rows and keep answers masked." disabled={!aiAvailable || disabled}
          onChange={(event) => setInstruction(event.target.value)} />
        <button className="button button-secondary" type="button" disabled={!aiAvailable || disabled || dirty || instruction.trim().length < 10}
          onClick={() => run(async () => {
            const response = await fetch("/api/admin/dbt-config/suggest", { method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ scope: "policy", model: base.model, revision: permissions.revision, instruction }) });
            const draft = await response.json();
            if (!response.ok) throw new Error(draft.error ?? "Could not draft permissions.");
            if (draft.question) { setNotice(draft.question); return; }
            const result = await submit("preview", {}, draft.policyYaml);
            if (result.proposed) showProposal(result.proposed);
          })}>Suggest policy</button>
        {!aiAvailable && <p className="muted">AI drafting requires a provider key in <Link className="text-link" href="/admin">Administration</Link>.</p>}
      </section>
    </div>
  </>;
}
