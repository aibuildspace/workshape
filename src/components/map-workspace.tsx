"use client";

import { useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDownAZ, ArrowDownWideNarrow, ChevronDown, Folder, Network, PanelLeftClose, PanelLeftOpen, Plus, Search, X } from "lucide-react";
import type { mapDirectory } from "@/lib/process-landscape";
import { catalogSearch } from "@/lib/department-navigation";
import type { DepartmentMap } from "@/lib/department-map-schema";
import type { MapDetail } from "./department-process-map-editor";
import type { MapSuggestion } from "./map-attachments";
import { MapChatLinks } from "./ai-sidebar";
import { MapScope } from "./map-scope";
import { MapLanding } from "./map-landing";

const Editor = dynamic(() => import("./department-process-map-editor").then((module) => module.DepartmentProcessMapEditor));

export type MapDirectory = ReturnType<typeof mapDirectory>;
export type MapEditorStart = {
  domainId: string; initial: MapDetail; blank?: boolean; backHref: string; backLabel: string;
  imported?: DepartmentMap; suggestion?: MapSuggestion; initialStep?: string | null;
};

export function MapWorkspace({ actorId, model, directory, editor, showChats=false }: {
  showChats?: boolean;
  actorId: string; model: string | null; directory: MapDirectory; editor?: MapEditorStart;
}) {
  const [started, setStarted] = useState<MapEditorStart>();
  const params = useSearchParams();
  const compose = params.get("compose");
  const current = editor ?? (params.get("draft") === "new" ? started : undefined);
  const [scope, setScope] = useState("");
  const [query, setQuery] = useState("");
  const [alphabetic, setAlphabetic] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [saved, setSaved] = useState<{ id: string; name: string; purpose: string }>();
  const [pending, setPending] = useState(false);
  const newButton = useRef<HTMLButtonElement>(null);
  const dock = useRef<HTMLElement>(null);
  const editing = !!current;
  const drawer = useRef<HTMLDialogElement>(null);
  const reveal = useRef<HTMLButtonElement>(null);
  const collapse = useRef<HTMLButtonElement>(null);
  // The container query sizes the dock before the first paint. Follow it
  // for dialog behaviour, including when the assistant changes the available width.
  useLayoutEffect(() => {
    const element = dock.current;
    if (!element) return;
    const syncDock = () => {
      const compact = !element.getClientRects().length;
      if (!compact) drawer.current?.close();
      setNarrow(compact);
    };
    syncDock();
    const observer = new ResizeObserver(syncDock);
    observer.observe(element);
    return () => observer.disconnect();
  }, [editing]);

  const { departments, maps } = directory;
  const visible = departments.filter((dept) => !scope || dept.id === scope);
  const match = catalogSearch(query);
  const activeId = saved?.id ?? current?.initial.id;
  const entries = saved && current ? [{ ...saved, domainId: current.domainId }, ...maps.filter((map) => map.id !== saved.id)] : maps;
  const groups = visible.map((dept) => {
    const items = entries.filter((map) => map.domainId === dept.id && match(map.name, map.purpose, dept.name));
    if (alphabetic) items.sort((a, b) => a.name.localeCompare(b.name));
    return { ...dept, items };
  }).filter((dept) => dept.items.length);
  const showPanel = !narrow && !collapsed;
  const closeDrawer = () => drawer.current?.close();
  function browse() {
    if (narrow) drawer.current?.showModal();
    else setCollapsed(false);
    requestAnimationFrame(() => (narrow ? drawer : dock).current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus());
  }
  const library = <div className="map-library">
    <div className="map-library-top">
      <MapScope departments={departments} value={scope} onChange={setScope} disabled={pending} />
      <button className="map-icon" ref={collapse} aria-label="Hide map library" title="Hide map library" type="button"
        onClick={() => {
          if (narrow) closeDrawer();
          else { setCollapsed(true); requestAnimationFrame(() => reveal.current?.focus()); }
        }}>{narrow ? <X /> : <PanelLeftClose />}</button>
    </div>
    <div className="map-search-row">
      <label><Search /><input type="search" aria-label="Search maps" placeholder="Search" value={query}
        onChange={(event) => setQuery(event.target.value)} /></label>
      {current ? <Link href="/maps" onClick={closeDrawer}><Plus /> New</Link> :
        <button type="button" disabled={pending || !departments.length} onClick={() => {
          closeDrawer(); newButton.current?.click();
        }}><Plus /> New</button>}
    </div>
    <div className="map-library-scroll">
      <details className="map-group" open>
        <summary>Maps</summary>
        <button type="button" className="map-icon map-sort" aria-label={alphabetic ? "Sort by last edited" : "Sort alphabetically"}
          title={alphabetic ? "Sort by last edited" : "Sort alphabetically"} onClick={() => setAlphabetic(!alphabetic)}>
          {alphabetic ? <ArrowDownAZ /> : <ArrowDownWideNarrow />}</button>
        {!groups.length && <p>{query ? "No matching maps" : "No saved maps yet"}</p>}
        {groups.map((dept) => <details key={dept.id} open className="map-folder">
          <summary title={dept.name}><ChevronDown /><Folder /><span>{dept.name}</span></summary>
          {dept.items.map((map) => <Link key={map.id} title={map.name} href={`/modules/${dept.id}/maps/${map.id}`}
            onClick={closeDrawer} aria-current={map.id === activeId ? "page" : undefined}><span>{map.name}</span></Link>)}
        </details>)}
      </details>
      {showChats && model && !editing && <MapChatLinks actorId={actorId} onOpen={closeDrawer} />}
    </div>
    <Link className="map-landscape-link" href="/process-landscape"><Network /> Process landscape</Link>
  </div>;
  return <div className="map-workspace" data-editing={editing} data-pinned={showPanel}>
    <aside ref={dock} aria-label="Map library" aria-hidden={!showPanel}>{showPanel && library}</aside>
    {narrow && <dialog className="map-library-drawer" aria-label="Map library" ref={drawer}
      onClick={(event) => { if (event.target === event.currentTarget) closeDrawer(); }}>{library}</dialog>}
    <div className="map-stage">
      <div className="map-breadcrumb">
        <button ref={reveal} type="button" className="map-icon" aria-label="Show map library" title="Show map library"
          onClick={() => {
            if (narrow) drawer.current?.showModal();
            else { setCollapsed(false); requestAnimationFrame(() => collapse.current?.focus()); }
          }}><PanelLeftOpen /></button>
        {current ? <><Link href="/maps">Processes</Link><span>/</span>
          <Link href={current.backHref} title={current.backLabel}>{current.backLabel}</Link></> :
          <strong>Processes</strong>}
      </div>
      {current ? <Editor key={current.initial.id ?? current.domainId} {...current} compose={compose} actorId={actorId} aiAvailable={!!model}
        onSaved={setSaved} /> :
        <MapLanding key={compose} compose={compose} actorId={actorId} model={model} departments={departments} maps={maps} browse={browse} scope={scope}
          setScope={setScope} open={(value) => {
            setStarted(value);
            setSaved(undefined);
            if (compose) window.history.replaceState(null, "", "/maps");
            window.history.pushState(null, "", "/maps?draft=new");
          }} newButton={newButton} pending={pending} setPending={setPending} />}
    </div>
  </div>;
}
