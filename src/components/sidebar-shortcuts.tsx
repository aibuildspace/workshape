"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, GripVertical, Minus, Pin, Plus, Search } from "lucide-react";
import { NavIcon, PageShortcutIcon } from "./sidebar-icons";
import { loadSidebarEditor, updateSidebar } from "../../app/tools/sidebar-actions";
import { catalogSearch } from "@/lib/department-navigation";
import type { Shortcut } from "@/lib/sidebar";
import { ToolIcon } from "./tool-icons";
import { WorkspaceDialog } from "./workspace-dialog";

const label = (item: Shortcut) => item.department ? `${item.name} in ${item.department}` : item.name;

function ShortcutContent({ item }: { item: Shortcut }) {
  return <>
    {item.toolId ? <ToolIcon id={item.toolId} compact /> : <PageShortcutIcon page={item.key} />}
    <span className="workspace-nav-label"><span>{item.name}</span>{item.department && <small>{item.department}</small>}</span>
  </>;
}

export function SidebarLinks({ items, section }: { items: Shortcut[]; section: string }) {
  const path = usePathname();
  const search = useSearchParams();
  const pinned = items.find(item => {
    if (!item.toolId) return false;
    const [target, query] = item.href.split("?");
    return target === path && (!query || new URLSearchParams(query).get("view") === search.get("view"));
  });
  const group = section === "objects" ? "tools" : ["agents", "templates"].includes(section) ? "modules" : section;
  return items.map(item => {
    const active = pinned ? pinned === item : item.key === group;
    return <Link key={item.key} href={item.href} className="sidebar-link" aria-label={label(item)}
      aria-current={active ? (item.toolId || ["work", "maps", "modules"].includes(section) ? "page" : "location") : undefined}>
      <ShortcutContent item={item} />
    </Link>;
  });
}

function useSaveSidebar() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  function save(input: unknown, done?: () => void) {
    setError("");
    start(async () => {
      try {
        const result = await updateSidebar(input);
        if (result.error) { setError(result.error); return; }
        router.refresh();
        done?.();
      } catch { setError("Could not save your sidebar. Try again."); }
    });
  }
  return { pending, error, save };
}

export function PinTool({ item, pinned }: { item: Shortcut; pinned: boolean }) {
  const { pending, error, save } = useSaveSidebar();
  const action = pinned ? `Remove ${label(item)} from sidebar` : `Pin ${label(item)} to sidebar`;
  return <>
    <button type="button" className="sidebar-pin" disabled={pending} aria-label={action} title={action}
      data-pinned={pinned} onClick={() => save({ operation: "pin", key: item.key, pinned: !pinned })}>
      <Pin size={17} fill={pinned ? "currentColor" : "none"} aria-hidden />
    </button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </>;
}

type Settings = Awaited<ReturnType<typeof loadSidebarEditor>>;
const dragType = "application/x-workshape-shortcut";

function SidebarEditor({ settings, close }: { settings: Settings; close: () => void }) {
  const [keys, setKeys] = useState(() => settings.items.map(item => item.key));
  const [query, setQuery] = useState("");
  const [over, setOver] = useState("");
  const [notice, setNotice] = useState("");
  const { pending, error, save } = useSaveSidebar();
  const choices = new Map(settings.choices.map(item => [item.key, item]));
  const matches = catalogSearch(query);
  const available = settings.choices.filter(item => !keys.includes(item.key) && matches(item.name, item.department ?? ""));
  function move(key: string, index: number) {
    if (!keys.includes(key) || index < 0 || index >= keys.length) return;
    const next = keys.filter(value => value !== key);
    next.splice(index, 0, key);
    setKeys(next);
    setNotice(`${label(choices.get(key)!)} moved to position ${index + 1}.`);
  }
  return <>
    {error && <p className="form-error" role="alert">{error}</p>}
    <span className="sr-only" role="status">{notice}</span>
    <div className="shortcut-scroll">
      <fieldset className="shortcut-choices" disabled={pending}>
        <h3>In your sidebar <span>Home and More stay fixed</span></h3>
        <ol aria-label="Sidebar order">{keys.map((key, index) => {
          const item = choices.get(key)!;
          return <li key={key} draggable={!pending} data-over={over === key}
            onDragStart={event => { event.dataTransfer.setData(dragType, key); event.dataTransfer.effectAllowed = "move"; }}
            onDragEnd={() => setOver("")}
            onDragOver={event => {
              if (!event.dataTransfer.types.includes(dragType)) return;
              event.preventDefault(); event.dataTransfer.dropEffect = "move"; setOver(key);
            }}
            onDrop={event => { event.preventDefault(); setOver(""); move(event.dataTransfer.getData(dragType), index); }}>
            <GripVertical size={15} className="shortcut-grip" aria-hidden /><ShortcutContent item={item} />
            <button aria-label={`Move ${label(item)} up`} title="Move up" disabled={!index}
              onClick={() => move(key, index - 1)}><ArrowUp size={16} /></button>
            <button aria-label={`Move ${label(item)} down`} title="Move down" disabled={index === keys.length - 1}
              onClick={() => move(key, index + 1)}><ArrowDown size={16} /></button>
            <button aria-label={`Remove ${label(item)}`} title="Remove from sidebar" onClick={() => {
              setKeys(keys.filter(k => k !== key)); setNotice(`${label(item)} removed.`);
            }}><Minus size={17} /></button>
          </li>;
        })}</ol>
        {!keys.length && <p className="muted">Only Home and More will remain.</p>}
        <div className="shortcut-search">
          <Search size={15} aria-hidden />
          <input type="search" aria-label="Find shortcuts" placeholder="Find shortcuts to add" value={query}
            onChange={event => setQuery(event.target.value)} />
        </div>
        <ul aria-label="Available shortcuts">{available.map(item => <li key={item.key}>
          <ShortcutContent item={item} />
          <button aria-label={`Add ${label(item)}`} title="Add to sidebar" onClick={() => {
            setKeys([...keys, item.key]); setNotice(`${label(item)} added.`);
          }}><Plus size={18} /></button>
        </li>)}</ul>
        {!available.length && <p className="muted">{query ? "No matching shortcuts to add." : "All available shortcuts added."}</p>}
      </fieldset>
    </div>
    <div className="shortcut-actions">
      <button className="button button-text" disabled={pending} onClick={() => {
        setKeys(settings.defaults); setQuery(""); setNotice("Default shortcuts restored. Save to apply.");
      }}>Restore defaults</button>
      <button className="button button-primary" disabled={pending}
        onClick={() => save({ operation: "save", keys, revision: settings.revision }, close)}>
        {pending ? "Saving…" : "Save sidebar"}
      </button>
    </div>
  </>;
}

export function CustomiseSidebar() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<Settings>();
  const [error, setError] = useState("");
  const [loading, start] = useTransition();
  function edit() {
    setError(""); setSettings(undefined); setOpen(true);
    start(async () => {
      try { setSettings(await loadSidebarEditor()); }
      catch { setError("Could not load shortcuts. Close and try again."); }
    });
  }
  return <>
    <button className="sidebar-customise" type="button" aria-label="Customise sidebar" aria-haspopup="dialog"
      onClick={edit} disabled={loading && !open}>
      <NavIcon name="customise" />
      <span className="workspace-nav-label">Customise sidebar</span>
    </button>
    {open && <WorkspaceDialog title="Customise sidebar"
      className="shortcut-editor" triggerLabel={null} initiallyOpen dialogRef={dialog} onDismiss={() => setOpen(false)}>
      {settings ? <SidebarEditor settings={settings} close={() => dialog.current?.close()} /> :
        error ? <p className="form-error" role="alert">{error}</p> : <p role="status">Loading shortcuts…</p>}
    </WorkspaceDialog>}
  </>;
}
