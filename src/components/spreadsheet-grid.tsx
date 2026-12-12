"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import type { readTableRows } from "@/lib/dbt-tables";
import { spreadsheetColumn, tableTitle, tableValue } from "@/lib/table-view";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";

type Grid = Awaited<ReturnType<typeof readTableRows>>;
type Cell = { row: number; column: number };
type Selection = Cell & { key: string; rowId?: string };
type CellEdit = {
  address: string; viewKey: string; column: string; rowId: string; revision: number;
  original: string; value: string; conflict?: boolean; latest?: string; blocked?: boolean;
};

function focusCellAddress(scroller: HTMLDivElement | null, address: string) {
  const cell = address && scroller?.querySelector<HTMLElement>(`[data-cell="${address}"]`);
  if (!cell) {
    scroller?.focus({ preventScroll: true });
    return;
  }
  cell.focus({ preventScroll: true });
  cell.scrollIntoView({ block: "nearest", inline: "nearest" });
}

export function SpreadsheetGrid({ grid, viewKey, title, sort, direction, busy, scroller, onSort, onOpen, onEditing, onSaved }: {
  grid: Grid; viewKey: string; title: string; sort: string; direction: "asc" | "desc"; busy: boolean;
  scroller: RefObject<HTMLDivElement | null>;
  onSort: (column: string) => void;
  onOpen: (row: Grid["rows"][number], number: number, trigger: HTMLButtonElement) => void;
  onEditing: (editing: boolean) => void;
  onSaved: () => void;
}) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const [edit, setEdit] = useState<CellEdit | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ key: string; column: string } | null>(null);
  const [expandedAddress, setExpandedAddress] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const restoringFocus = useRef(false);
  const rowStart = (grid.page - 1) * grid.pageSize;
  const idColumn = grid.columns.indexOf("requester_id");
  const rowIndex = selection?.rowId ? grid.rows.findIndex((row) => row.values[idColumn] === selection.rowId) : selection?.row ?? -1;
  const cell = selection?.key === viewKey && grid.rows[rowIndex] && grid.columns[selection.column]
    ? { row: rowIndex, column: selection.column } : null;
  const column = cell ? grid.columns[cell.column] : undefined;
  const masked = !!column && grid.maskedColumns.includes(column);
  const value = cell ? grid.rows[cell.row]?.values[cell.column] : undefined;
  const address = cell ? cellAddress(cell) : "";
  const columnLabel = edit ? tableTitle(edit.column) : column ? tableTitle(column) : "";
  const inlineEditing = !!edit && edit.viewKey === viewKey && column === edit.column &&
    !!cell && grid.rows[cell.row].values[idColumn] === edit.rowId;
  const activeAddress = inlineEditing ? address : edit?.address ?? address;
  const displayedValue = cell ? masked ? "Masked" : tableValue(value) : "";
  const expandable = !edit && !masked && (displayedValue.length > 24 || displayedValue.includes("\n"));
  const expanded = expandable && expandedAddress === `${viewKey}:${address}`;
  const dirty = !!edit && edit.value !== edit.original;
  const multilineEdit = !!edit && (edit.value.includes("\n") || edit.value.length > 54);
  const canEdit = (name: string, row: Grid["rows"][number]) => grid.editableColumns.includes(name) && !grid.maskedColumns.includes(name) &&
    typeof row.values[idColumn] === "string" && row.revision !== null;
  useUnsavedDraftWarning(dirty);

  const editingAddress = edit?.address;
  useEffect(() => {
    const editor = input.current;
    if (editingAddress && editor) {
      editor.focus({ preventScroll: true });
      const end = editor.value.length;
      editor.setSelectionRange(end, end);
      editor.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }, [editingAddress, inlineEditing]);

  useEffect(() => {
    if (busy || edit || !restoringFocus.current) return;
    restoringFocus.current = false;
    focusCellAddress(scroller.current, address);
  }, [address, busy, edit, scroller]);

  const hasConflict = !!edit?.conflict;
  const reviewedConflict = !!edit && (edit.latest !== undefined || !!edit.blocked);

  useEffect(() => {
    if (saving) return;
    if (hasConflict) reviewButton.current?.focus();
    else if (reviewedConflict) input.current?.focus({ preventScroll: true });
  }, [hasConflict, reviewedConflict, saving]);

  function cellAddress(position: Cell) {
    return spreadsheetColumn(position.column) + (rowStart + position.row + 1);
  }

  function select(position: Cell, focus = true) {
    const rowId = grid.rows[position.row]?.values[idColumn];
    setSelection({ ...position, key: viewKey, rowId: grid.model === "policy_fixture" && typeof rowId === "string" ? rowId : undefined });
    if (focus) focusCellAddress(scroller.current, cellAddress(position));
  }

  function startEdit(position: Cell, typed?: string) {
    const row = grid.rows[position.row];
    const name = grid.columns[position.column];
    if (busy || edit || !row || !name || !canEdit(name, row) || row.revision === null) return;
    const rowId = row.values[idColumn];
    if (typeof rowId !== "string") return;
    const original = String(row.values[position.column] ?? "");
    setError("");
    setSaved(null);
    select(position, false);
    setEdit({ address: cellAddress(position), viewKey, column: name, rowId, revision: row.revision, original, value: typed ?? original });
    onEditing(true);
  }

  function finishEdit(next = cell) {
    restoringFocus.current = true;
    setEdit(null);
    setError("");
    onEditing(false);
    if (next) select(next, false);
  }

  function cancelEdit() {
    if (!edit || saving) return;
    finishEdit();
    if (edit.conflict || edit.latest !== undefined || edit.blocked) onSaved();
  }

  function handleCellKey(event: KeyboardEvent<HTMLTableCellElement>, position: Cell) {
    if (edit || busy || event.altKey || event.nativeEvent.isComposing) return;
    const firstColumn = event.key === "Home";
    const lastColumn = event.key === "End";
    if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      startEdit(position);
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    const row = position.row + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0);
    const nextColumn = firstColumn ? 0 : lastColumn ? grid.columns.length - 1 :
      position.column + (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0);
    if (firstColumn || lastColumn || event.key.startsWith("Arrow")) {
      event.preventDefault();
      select({ row: Math.max(0, Math.min(grid.rows.length - 1, row)),
        column: Math.max(0, Math.min(grid.columns.length - 1, nextColumn)) });
    } else if (event.key.length === 1 && event.key !== " " && canEdit(grid.columns[position.column], grid.rows[position.row])) {
      event.preventDefault();
      startEdit(position, event.key);
    }
  }

  async function loadLatest() {
    if (!edit || saving) return;
    setSaving(true);
    setError("");
    try {
      const lookup = new URLSearchParams({ model: grid.model, row: edit.rowId });
      const response = await fetch(`/api/tables?${lookup}`, { cache: "no-store" });
      const latest = await response.json().catch(() => null) as (Grid & { error?: string }) | null;
      const row = latest?.rows?.[0];
      if (!response.ok || !latest || !row || row.revision === null) {
        setError(latest?.error ?? "Could not load the latest row. Try again.");
        return;
      }
      const index = latest.columns.indexOf(edit.column);
      const blocked = index < 0 || !latest.editableColumns.includes(edit.column) || latest.maskedColumns.includes(edit.column);
      setEdit({ ...edit, conflict: false, blocked, revision: row.revision,
        original: blocked ? edit.original : String(row.values[index] ?? ""),
        latest: blocked ? undefined : tableValue(row.values[index]) });
    } catch { setError("Could not load the latest row. Try again."); }
    finally { setSaving(false); }
  }

  async function save(next = cell) {
    if (!edit || saving || edit.conflict || edit.blocked) return;
    if (!dirty) {
      finishEdit(next);
      if (edit.latest !== undefined) onSaved();
      return;
    }
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/tables", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update", model: grid.model, rowId: edit.rowId, column: edit.column,
          rowRevision: edit.revision, value: edit.value }) });
      const data = await response.json().catch(() => null) as { error?: string; rowRevision?: number } | null;
      if (!response.ok || typeof data?.rowRevision !== "number") {
        if (response.status === 409) {
          setEdit({ ...edit, conflict: true });
          setError("This row changed. Review the latest value before saving.");
        } else setError(data?.error ?? "Could not save the cell.");
        return;
      }
      finishEdit(next);
      setSaved({ key: edit.viewKey, column: edit.column });
      onSaved();
    } catch { setError("Could not save the cell. Try again."); }
    finally { setSaving(false); }
  }

  function handleEditorKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || !edit) return;
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEdit();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      const next = inlineEditing && cell && cell.row + 1 < grid.rows.length ? { ...cell, row: cell.row + 1 } : cell;
      void save(next);
      return;
    }
    if (event.key !== "Tab" || !inlineEditing || !cell || edit.conflict || edit.blocked) return;
    const offset = cell.row * grid.columns.length + cell.column + (event.shiftKey ? -1 : 1);
    if (offset < 0 || offset >= grid.rows.length * grid.columns.length) return;
    event.preventDefault();
    void save({ row: Math.floor(offset / grid.columns.length), column: offset % grid.columns.length });
  }

  const editor = edit && <textarea id="spreadsheet-editor" ref={input}
    className={inlineEditing ? "spreadsheet-inline-editor" : undefined}
    aria-label={`Edit ${columnLabel}, cell ${activeAddress}`} aria-describedby="spreadsheet-editor-help" rows={3} value={edit.value} maxLength={500} readOnly={saving}
    onChange={(event) => setEdit({ ...edit, value: event.target.value })} onKeyDown={handleEditorKey} />;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save();
  }

  return <form aria-label="Selected cell" onSubmit={submit}>
    <div className="spreadsheet-value-bar" data-editing={!!edit || undefined}
      data-multiline={(!!edit && !inlineEditing) || expanded || undefined}>
      <span className="spreadsheet-address">
        <span className="sr-only">{activeAddress ? "Cell " : "No cell selected"}</span>
        <span aria-hidden={activeAddress ? undefined : true}>{activeAddress || "—"}</span>
      </span>
      {inlineEditing ? <p className="spreadsheet-edit-label">Editing {columnLabel}</p> :
        <div className="spreadsheet-value">
          {edit ? editor : <>
            <label htmlFor="spreadsheet-value" className={columnLabel ? undefined : "sr-only"}>{columnLabel || "Cell value"}</label>
            <textarea id="spreadsheet-value" rows={expanded ? 3 : 1} wrap={expanded ? "soft" : "off"} value={displayedValue}
              placeholder="Select a cell to see its value" readOnly />
          </>}
        </div>}
      {edit ? <div className="spreadsheet-cell-actions">
        {edit.conflict ? <button ref={reviewButton} type="button" className="local-toolbar-button" disabled={saving} onClick={loadLatest}>Review latest</button> :
          <button type="submit" className="local-toolbar-button spreadsheet-edit-button" aria-label={saving ? "Saving cell" : "Save cell"} disabled={!dirty || saving || edit.blocked}>
            {saving ? "Saving…" : "Save"}</button>}
        <button type="button" className="local-toolbar-button" disabled={saving} onClick={cancelEdit}>Cancel</button>
      </div> : cell && column && <div className="spreadsheet-cell-actions">
        {canEdit(column, grid.rows[cell.row])
          ? <button type="button" className="local-toolbar-button spreadsheet-edit-button" aria-label="Edit cell"
            disabled={busy} onClick={() => startEdit(cell)}>Edit</button>
          : !masked && <span className="spreadsheet-readonly">Read only</span>}
        {expandable && <button type="button" className="local-toolbar-button spreadsheet-expand" aria-label={expanded ? "Collapse cell value" : "Expand cell value"}
          title={expanded ? "Collapse cell value" : "Expand cell value"} aria-expanded={expanded} aria-controls="spreadsheet-value"
          disabled={busy} onClick={() => setExpandedAddress(expanded ? null : `${viewKey}:${address}`)}>
          <span className="local-page-chevron" aria-hidden="true" />
        </button>}
      </div>}
      {!edit && saved?.key === viewKey && <p className="spreadsheet-saved" role="status">
        <span aria-hidden="true">Saved</span><span className="sr-only">{tableTitle(saved.column)} saved.</span>
      </p>}
      {edit && (edit.latest !== undefined || edit.blocked) && <p className="spreadsheet-edit-feedback" role="status">
        {edit.blocked ? "Editing access changed. You can copy your draft." : <>Latest saved value <strong>{edit.latest}</strong>. Review it before saving.</>}
      </p>}
      {error && <p className="spreadsheet-edit-feedback notice error" role="alert">{error}</p>}
    </div>
    <div ref={scroller} className="local-table-scroll" role="region" aria-label={`${title} table`} tabIndex={-1} aria-busy={busy || undefined}>
      <table className="local-table" role="grid" aria-label={title} aria-describedby="spreadsheet-help">
        <thead><tr><th scope="col" className="local-row-number"><span>Row</span></th>
          {grid.columns.map((name, index) => {
            const columnSort = sort === name ? direction : undefined;
            return <th key={name} scope="col" data-active={cell?.column === index || undefined}
              aria-sort={columnSort === "asc" ? "ascending" : columnSort === "desc" ? "descending" : undefined}>
              <span className="spreadsheet-column-letter" aria-hidden="true">{spreadsheetColumn(index)}</span>
              {grid.maskedColumns.includes(name) ? <span className="spreadsheet-column-label">{tableTitle(name)}</span> :
                <button className="spreadsheet-column-label" type="button" disabled={!!edit || busy} onClick={() => onSort(name)}
                  aria-label={`${tableTitle(name)}, sort ${columnSort === "asc" ? "descending" : "ascending"}`}>
                  {tableTitle(name)}<span aria-hidden="true">{columnSort === "asc" ? "↑" : columnSort === "desc" ? "↓" : ""}</span>
                </button>}
            </th>;
          })}
        </tr></thead>
        <tbody>{grid.rows.map((row, rowIndex) => {
          const number = rowStart + rowIndex + 1;
          const rowId = row.values[idColumn];
          return <tr key={grid.model === "policy_fixture" && typeof rowId === "string" ? rowId : number}>
            <th scope="row" className="local-row-number" data-active={cell?.row === rowIndex || undefined}>
              <button className="local-row-open" type="button" aria-haspopup="dialog" aria-label={`Open row ${number}`}
                data-open-row={number} data-record-id={typeof rowId === "string" ? rowId : undefined} disabled={busy || !!edit}
                onClick={(event) => onOpen(row, number, event.currentTarget)}>{number.toLocaleString("en-AU")}</button>
            </th>
            {grid.columns.map((name, columnIndex) => {
              const position = { row: rowIndex, column: columnIndex };
              const code = cellAddress(position);
              const hidden = grid.maskedColumns.includes(name);
              const selected = cell?.row === rowIndex && cell.column === columnIndex;
              const roving = selected || (!cell && rowIndex === 0 && columnIndex === 0);
              const editing = inlineEditing && selected;
              return <td key={name} role="gridcell" data-cell={code} tabIndex={roving && !edit ? 0 : -1}
                aria-selected={selected} aria-readonly={!canEdit(name, row)} className={hidden ? "local-masked-cell" : undefined}
                data-editing={editing || undefined} data-multiline={editing && multilineEdit || undefined}
                onFocus={() => { if (!edit && !busy) select(position, false); }}
                onClick={() => { if (!edit && !busy) select(position); }} onDoubleClick={() => startEdit(position)}
                onKeyDown={(event) => handleCellKey(event, position)}>
                {editing ? <><span className="spreadsheet-edit-width" aria-hidden="true">{tableValue(row.values[columnIndex])}</span>{editor}</> :
                  hidden ? <span className="local-masked-value">Masked</span> : tableValue(row.values[columnIndex])}
              </td>;
            })}
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p id="spreadsheet-help" className="sr-only">Use the arrow keys to move and select a row number for details. Double-click or press Enter to edit a writable cell.</p>
    <p id="spreadsheet-editor-help" className="sr-only">Enter saves, Shift plus Enter adds a line, and Escape cancels. Tab saves and moves to the next cell within this page.</p>
  </form>;
}
