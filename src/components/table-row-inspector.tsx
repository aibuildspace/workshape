"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { readTableRows } from "@/lib/dbt-tables";
import { tableTitle, tableValue } from "@/lib/table-view";

type Grid = Awaited<ReturnType<typeof readTableRows>>;
type Layout = Pick<Grid, "model" | "revision" | "columns" | "maskedColumns" | "editableColumns">;
type Edit = { column: string; value: string };
export type TableRecord = { row: Grid["rows"][number]; number: number };

export function TableRowInspector({ grid, selected, previous, next, onMove, onClose, onSaved }: {
  grid: Layout; selected: TableRecord; previous?: TableRecord; next?: TableRecord;
  onMove: (record: TableRecord) => void; onClose: () => void; onSaved: (message?: string, row?: Grid["rows"][number]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [{ layout, row }, setRecord] = useState({ layout: grid, row: selected.row });
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [latestLoaded, setLatestLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const rowId = row.values[layout.columns.indexOf("requester_id")];
  const editColumn = edit?.column;
  const canMove = !busy && !edit && layout.revision === grid.revision;

  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    if (editColumn) input.current?.focus();
    else closeButton.current?.focus();
  }, [editColumn]);

  function close() {
    if (busy) return;
    if (edit && edit.value !== String(row.values[layout.columns.indexOf(edit.column)] ?? "") &&
      !window.confirm("Discard the unsaved cell edit?")) return;
    if (stale) onSaved();
    dialog.current?.close();
  }

  function editCell(column: string, value: unknown) {
    setError("");
    setNotice("");
    setLatestLoaded(false);
    setEdit({ column, value: String(value ?? "") });
  }

  function move(record?: TableRecord) {
    if (!record || !canMove) return;
    setRecord({ layout: grid, row: record.row });
    setError("");
    setNotice("");
    setLatestLoaded(false);
    if (body.current) body.current.scrollTop = 0;
    onMove(record);
  }

  function endEdit(column: string) {
    setEdit(null);
    setLatestLoaded(false);
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLButtonElement>(`[data-edit-column="${column}"]`)?.focus());
  }

  function cancelEdit() {
    if (!edit || busy) return;
    if (stale) {
      onSaved();
      dialog.current?.close();
      return;
    }
    setError("");
    endEdit(edit.column);
  }

  async function loadLatest() {
    if (typeof rowId !== "string" || busy) return;
    setBusy(true);
    setError("");
    try {
      const lookup = new URLSearchParams({ model: layout.model, row: rowId });
      const response = await fetch(`/api/tables?${lookup}`, { cache: "no-store" });
      const updated = await response.json() as Grid & { error?: string };
      if (!response.ok || !updated.rows[0]) {
        setError(updated.error ?? "This row is unavailable.");
        return;
      }
      setRecord({ layout: updated, row: updated.rows[0] });
      setStale(false);
      setLatestLoaded(true);
    } catch { setError("Could not load the latest row. Try again."); }
    finally { setBusy(false); }
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit || busy || stale || typeof rowId !== "string" || row.revision === null ||
      !layout.editableColumns.includes(edit.column)) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/tables", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update", model: layout.model, rowId, rowRevision: row.revision, ...edit }) });
      const data = await response.json().catch(() => null) as { error?: string; rowRevision?: number } | null;
      if (!response.ok || typeof data?.rowRevision !== "number") {
        if (response.status === 409) setStale(true);
        setError(data?.error ?? "Could not save the cell.");
        return;
      }
      const revision = data.rowRevision;
      const values = row.values.map((value, index) => layout.columns[index] === edit.column ? edit.value : value);
      setRecord({ layout, row: { values, revision } });
      endEdit(edit.column);
      setNotice(`${tableTitle(edit.column)} saved.`);
      onSaved(`${tableTitle(edit.column)} saved.`, { values, revision });
    } catch { setError("Could not save the cell. Try again."); }
    finally { setBusy(false); }
  }

  const removedColumn = edit && !layout.columns.includes(edit.column);
  const columns = removedColumn ? [...layout.columns, edit.column] : layout.columns;
  return <dialog className="workspace-dialog table-row-inspector" ref={dialog} aria-labelledby={titleId} onClose={onClose}
    onCancel={(event) => { event.preventDefault(); if (edit) cancelEdit(); else close(); }}>
    <div className="workspace-dialog-header">
      <div><h2 id={titleId} aria-live="polite">Row {selected.number}</h2><p className="muted">{tableTitle(layout.model)}</p></div>
      <button className="workspace-dialog-close" ref={closeButton} type="button" disabled={busy}
        aria-label="Close row" onClick={close}><span aria-hidden="true">×</span></button>
    </div>
    <div ref={body} className="workspace-dialog-body" tabIndex={0} role="region" aria-label="Row fields">
      {notice && <p className="notice success" role="status">{notice}</p>}
      <dl className="table-inspector-fields">{columns.map((column, index) => {
        const name = tableTitle(column);
        const value = row.values[index];
        const masked = layout.maskedColumns.includes(column);
        const canEdit = layout.editableColumns.includes(column) && typeof rowId === "string" && row.revision !== null;
        return <div key={column}>
          <dt>{name}</dt>
          <dd>{edit?.column === column ? <form onSubmit={save} className="table-inspector-edit">
            {latestLoaded && <p className="field-hint" role="status">{canEdit
              ? <>Saved value <strong>{tableValue(value)}</strong>. Review it before saving your draft.</>
              : "Your access to edit this cell changed. You can still copy your draft."}</p>}
            <textarea ref={input} aria-label={`Edit ${name}`} value={edit.value} readOnly={busy} maxLength={500} rows={4}
              onChange={(event) => setEdit({ ...edit, value: event.target.value })} />
            {error && <p className="notice error" role="alert">{error}</p>}
            <div className="button-group">
              {stale ? <button type="button" className="button button-secondary" disabled={busy} onClick={loadLatest}>
                {busy ? "Loading…" : "Review latest row"}</button> :
                <button type="submit" className="button button-primary" disabled={busy || !canEdit || edit.value === String(value ?? "")}>
                  {busy ? "Saving…" : "Save cell"}</button>}
              <button type="button" className="button button-text" disabled={busy} onClick={cancelEdit}>Cancel edit</button>
            </div>
          </form> : <>
            <span className={masked ? "local-masked-value" : undefined}>{masked ? "Masked" : tableValue(value)}</span>
            {canEdit && !edit && <button type="button" className="button button-text" aria-label={`Edit ${name}`}
              data-edit-column={column} onClick={() => editCell(column, value)}>Edit</button>}
          </>}</dd>
        </div>;
      })}</dl>
    </div>
    {(previous || next) && <nav className="table-inspector-nav" aria-label="Browse rows">
      <button className="button button-secondary" type="button" aria-disabled={!canMove || !previous}
        onClick={() => move(previous)}>Previous row</button>
      <button className="button button-secondary" type="button" aria-disabled={!canMove || !next}
        onClick={() => move(next)}>Next row</button>
    </nav>}
  </dialog>;
}
