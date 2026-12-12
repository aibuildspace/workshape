"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { availableTables, readTableRows } from "@/lib/dbt-tables";
import { tableIdentifier, tablePageSizes, tableTitle } from "@/lib/table-view";
import { AskAboutTableButton } from "./ai-sidebar";
import { SpreadsheetGrid } from "./spreadsheet-grid";
import { TableRowInspector, type TableRecord } from "./table-row-inspector";

type Table = ReturnType<typeof availableTables>[number];
type Grid = Awaited<ReturnType<typeof readTableRows>>;
type Result = { key: string; grid?: Grid; error?: string; needsBuild?: boolean };
const formatNumber = new Intl.NumberFormat("en-AU").format;

export function LocalTables({ tables, canManage }: { tables: Table[]; canManage: boolean }) {
  const query = useSearchParams();
  const table = tables.find(({ name }) => name === query.get("model")) ?? tables[0];
  return table ? <TableGrid key={table.name} table={table} tables={tables} canManage={canManage} /> :
    <><header className="workspace-heading"><h1>Tables</h1></header>
      <section className="panel content-panel"><h2>No tables available</h2>
        <p className="muted">Ask your workspace administrator for table access.</p></section></>;
}

function TableGrid({ table, tables, canManage }: { table: Table; tables: Table[]; canManage: boolean }) {
  const query = useSearchParams();
  const requestedPage = Number(query.get("page"));
  const page = Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1_000_000 ? requestedPage : 1;
  const size = tablePageSizes.find((option) => option === Number(query.get("size"))) ?? tablePageSizes[0];
  const search = (query.get("q") ?? "").trim().slice(0, 100);
  const requestedSort = query.get("sort") ?? "";
  const sort = tableIdentifier.test(requestedSort) ? requestedSort : "";
  const direction = query.get("direction") === "desc" ? "desc" : "asc";
  const params = new URLSearchParams({ model: table.name, page: String(page), size: String(size) });
  if (search) params.set("q", search);
  if (sort) { params.set("sort", sort); params.set("direction", direction); }
  const url = `/api/tables?${params}`;
  const [result, setResult] = useState<Result | null>(null);
  const [record, setRecord] = useState<{ selected: TableRecord; grid: Grid } | null>(null);
  const [searchDraft, setSearchDraft] = useState(search);
  const [cellEditing, setCellEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const settingsMenu = useRef<HTMLDivElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const submittedSearch = useRef(search);
  const composing = useRef(false);
  const requestKey = `${url}:${refresh}`;
  const current = result?.key === requestKey ? result : null;
  const fetching = !current;
  const grid = current?.grid ?? (fetching ? result?.grid : undefined);
  const waitingForSearch = searchDraft.trim() !== search;
  const rowStart = grid ? (grid.page - 1) * grid.pageSize : 0;
  const lastPage = grid ? Math.max(1, Math.ceil(grid.count / grid.pageSize)) : 1;

  useEffect(() => {
    if (search !== submittedSearch.current) {
      clearTimeout(searchTimer.current);
      submittedSearch.current = search;
      setSearchDraft(search);
    }
  }, [search]);

  useEffect(() => {
    function restoreSearch() {
      clearTimeout(searchTimer.current);
      const next = (new URLSearchParams(window.location.search).get("q") ?? "").trim().slice(0, 100);
      submittedSearch.current = next;
      setSearchDraft(next);
    }
    window.addEventListener("popstate", restoreSearch);
    return () => {
      clearTimeout(searchTimer.current);
      window.removeEventListener("popstate", restoreSearch);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (controller.signal.aborted) return;
        if (response.ok && data) setResult({ key: requestKey, grid: data as Grid });
        else setResult({ key: requestKey, error: data?.error ?? "Could not load the table.", needsBuild: response.status === 409 });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ key: requestKey, error: "Could not load the table. Try again." });
      });
    return () => controller.abort();
  }, [url, requestKey]);

  function changeQuery(changes: Record<string, string>) {
    if (cellEditing) return;
    setError("");
    setNotice("");
    const current = window.location.search;
    const selected = new URLSearchParams(current);
    selected.delete("view");
    selected.set("model", table.name);
    if (!selected.has("page")) selected.set("page", String(page));
    if (!selected.has("size")) selected.set("size", String(size));
    for (const [key, value] of Object.entries(changes)) {
      if (value) selected.set(key, value);
      else selected.delete(key);
    }
    if (`?${selected}` !== current) window.history.pushState(null, "", `/tables?${selected}`);
    if (scroller.current) scroller.current.scrollTop = 0;
  }

  function applySearch(value: string) {
    clearTimeout(searchTimer.current);
    const next = value.trim();
    submittedSearch.current = next;
    if ((new URLSearchParams(window.location.search).get("q") ?? "") !== next) changeQuery({ q: next, page: "1" });
  }

  function queueSearch(value: string) {
    setSearchDraft(value);
    clearTimeout(searchTimer.current);
    if (!composing.current) searchTimer.current = setTimeout(() => applySearch(value), 400);
  }

  async function createRow() {
    if (creating || fetching) return;
    setCreating(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/tables", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", model: table.name }) });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setError(data?.error ?? "Could not add your row.");
        if (response.status === 409) setRefresh((count) => count + 1);
        return;
      }
      if (search || page !== 1) changeQuery({ q: "", page: "1" });
      setRefresh((count) => count + 1);
      setNotice("Your row was added.");
    } catch { setError("Could not add your row. Try again."); }
    finally { setCreating(false); }
  }

  function inspectRow(row: Grid["rows"][number], number: number, trigger: HTMLButtonElement) {
    if (fetching || waitingForSearch || !grid) return;
    opener.current = trigger;
    setRecord({ selected: { row, number }, grid });
  }

  function restoreFocus() {
    setRecord(null);
    const trigger = opener.current;
    const id = record?.grid.model === "policy_fixture" ? record.selected.row.values[record.grid.columns.indexOf("requester_id")] : undefined;
    requestAnimationFrame(() => {
      const sameRow = typeof id === "string" ? Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("[data-open-row]") ?? [])
        .find((button) => button.dataset.recordId === id) : undefined;
      const target = trigger?.isConnected && (typeof id !== "string" || trigger.dataset.recordId === id) ? trigger : sameRow;
      (target ?? scroller.current ?? searchInput.current)?.focus();
    });
  }

  function moveToRow(next: TableRecord) {
    if (!record) return;
    opener.current = panel.current?.querySelector<HTMLButtonElement>(`[data-open-row="${next.number}"]`) ?? null;
    setRecord({ ...record, selected: next });
  }

  const rowAt = (number: number): TableRecord | undefined => {
    if (!record) return;
    const row = record.grid.rows[number - (record.grid.page - 1) * record.grid.pageSize - 1];
    return row && { row, number };
  };

  const title = tableTitle(table.name);
  const pageable = lastPage > 1 || page > 1;
  return <section ref={panel} className="local-table-panel" aria-labelledby="local-table-title">
    <header className="local-table-toolbar">
      <p className="local-table-parent">Tables</p>
      <h1 id="local-table-title">{title}</h1>
      <div className="local-table-toolbar-actions">
        <AskAboutTableButton model={table.name} title={title} disabled={cellEditing} />
        {canManage && <>
          <button type="button" className="local-table-settings" popoverTarget="local-table-settings-menu"
            aria-label="Table settings" title="Table settings" disabled={cellEditing} onClick={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              settingsMenu.current?.style.setProperty("right", `${document.documentElement.clientWidth - bounds.right}px`);
              settingsMenu.current?.style.setProperty("top", `${Math.max(8, Math.min(bounds.bottom + 6, window.innerHeight - 96))}px`);
            }}><span aria-hidden="true">⋯</span></button>
          <div ref={settingsMenu} id="local-table-settings-menu" className="local-table-settings-menu" popover="auto">
            <Link href="/admin/tables" onClick={() => settingsMenu.current?.hidePopover()}>Table configuration</Link>
            <Link href={`/admin/permissions?model=${encodeURIComponent(table.name)}`}
              onClick={() => settingsMenu.current?.hidePopover()}>Table permissions</Link>
          </div>
        </>}
      </div>
      {table.description && <p className="local-table-description">{table.description}</p>}
    </header>
    <div className="local-sheet">
      <div className="local-sheet-controls">
        <form className="local-table-controls" role="search" aria-label="Table rows" onSubmit={(event) => {
          event.preventDefault();
          if (!cellEditing && !composing.current) applySearch(searchDraft);
        }}>
          {tables.length > 1 && <select aria-label="Table" disabled={cellEditing} value={table.name} onChange={(event) => changeQuery({
            model: event.target.value, q: "", sort: "", direction: "", page: "1",
          })}>
            {tables.map(({ name }) => <option key={name} value={name}>{tableTitle(name)}</option>)}
          </select>}
          <div className="local-search-input">
            <label htmlFor="table-search" className="sr-only">Search rows</label>
            <span className="local-search-icon" aria-hidden="true" />
            <input id="table-search" ref={searchInput} type="search" disabled={cellEditing} value={searchDraft} maxLength={100}
              placeholder="Search rows" onChange={(event) => queueSearch(event.target.value)}
              onCompositionStart={() => { composing.current = true; clearTimeout(searchTimer.current); }}
              onCompositionEnd={(event) => { composing.current = false; queueSearch(event.currentTarget.value); }} />
            {searchDraft && <button className="local-search-clear" type="button" disabled={cellEditing} aria-label="Clear search" title="Clear search" onClick={() => {
              setSearchDraft(""); applySearch(""); searchInput.current?.focus();
            }}><span aria-hidden="true">×</span></button>}
          </div>
        </form>
        {grid?.canCreate && <button type="button" className="local-toolbar-button local-add-row" disabled={creating || fetching || cellEditing}
          onClick={createRow}>{creating ? "Adding…" : "Add my row"}</button>}
        <div className="local-table-actions">
          <p role="status">{fetching ? "Loading rows…" : grid && (grid.rows.length
            ? <><span className="sr-only">Rows </span>{formatNumber(rowStart + 1)}–{formatNumber(rowStart + grid.rows.length)} of {formatNumber(grid.count)}</>
            : `${formatNumber(grid.count)} ${grid.count === 1 ? "row" : "rows"}`)}</p>
          {grid &&
            <select aria-label="Rows per page" disabled={cellEditing} value={size} onChange={(event) => changeQuery({ size: event.target.value, page: "1" })}>
              {tablePageSizes.map((option) => <option value={option} key={option}>{option} / page</option>)}
            </select>}
          {grid && pageable && <nav className="local-table-pagination" aria-label="Table pages">
            <button type="button" className="local-toolbar-button" aria-label="Previous" title="Previous page" aria-disabled={fetching || cellEditing || page === 1}
              onClick={() => { if (!fetching && page > 1) changeQuery({ page: String(Math.min(page - 1, lastPage)) }); }}><span className="local-page-chevron" aria-hidden="true" /></button>
            <span><span className="sr-only">Page </span>{formatNumber(Math.min(grid.page, lastPage))}<span aria-hidden="true"> / </span><span className="sr-only"> of </span>{formatNumber(lastPage)}</span>
            <button type="button" className="local-toolbar-button" aria-label="Next" title="Next page" aria-disabled={fetching || cellEditing || page >= lastPage}
              onClick={() => { if (!fetching && page < lastPage) changeQuery({ page: String(page + 1) }); }}><span className="local-page-chevron" aria-hidden="true" /></button>
          </nav>}
        </div>
      </div>
      {current?.error && <div className="notice error" role="alert">
        <p>{current.error}</p><div className="button-group">
          {current.needsBuild && canManage && <Link className="text-link" href="/admin/tables">Open table configuration</Link>}
          {sort || search ? <button type="button" className="button button-text" onClick={() => changeQuery({ q: "", sort: "", direction: "", page: "1" })}>
            Reset view</button> : <button type="button" className="button button-secondary" onClick={() => setRefresh((count) => count + 1)}>Retry</button>}
        </div>
      </div>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice success" role="status">{notice}</p>}
      {grid && <>
        <SpreadsheetGrid grid={grid} viewKey={url} title={title} sort={sort} direction={direction}
          busy={fetching || waitingForSearch || creating} scroller={scroller} onOpen={inspectRow}
          onSort={(column) => changeQuery({ sort: column, direction: sort === column && direction === "asc" ? "desc" : "asc", page: "1" })}
          onEditing={setCellEditing} onSaved={() => setRefresh((count) => count + 1)} />
        {!fetching && !grid.rows.length && <p className="local-table-empty muted">
          {grid.page > lastPage ? "This page is empty." : search ? "No rows match your search." : "No rows are available to you."}
        </p>}
      </>}
    </div>
    {record && <TableRowInspector grid={record.grid} selected={record.selected} onClose={restoreFocus}
      previous={rowAt(record.selected.number - 1)} next={rowAt(record.selected.number + 1)} onMove={moveToRow} onSaved={(message, updated) => {
      if (message) setNotice(message);
      if (updated) setRecord((current) => {
        if (!current) return current;
        const index = current.selected.number - (current.grid.page - 1) * current.grid.pageSize - 1;
        const rows = current.grid.rows.map((row, position) => position === index ? updated : row);
        return { selected: { ...current.selected, row: updated }, grid: { ...current.grid, rows } };
      });
      setRefresh((count) => count + 1);
    }} />}
  </section>;
}
