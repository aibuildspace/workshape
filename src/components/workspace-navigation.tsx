"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { NavIcon } from "./sidebar-icons";
import { FirstPaint } from "./first-paint";

const sidebarPreferenceKey = "workshape-sidebar-expanded:v2";

export function WorkspaceNavigation({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(true);
  const toggle = useRef<HTMLButtonElement>(null);
  const navigation = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    let preference: string | null = null;
    try { preference = localStorage.getItem(sidebarPreferenceKey); }
    catch { /* A tab preference can still be available. */ }
    try { preference ??= sessionStorage.getItem(sidebarPreferenceKey); }
    catch { /* Keep the compact default when storage is unavailable. */ }
    setCollapsed(preference !== "true");
  }, []);
  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: Event) {
      if (event.target instanceof Node && !navigation.current?.contains(event.target) && !toggle.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [open]);

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem(sidebarPreferenceKey, String(!next)); }
    catch { /* Keep the choice in this tab when persistent storage is unavailable. */ }
    try { sessionStorage.setItem(sidebarPreferenceKey, String(!next)); }
    catch { /* Keep the current choice until navigation. */ }
  }
  return <>
    <button ref={toggle} type="button" className="workspace-menu-toggle" aria-expanded={open}
      aria-controls="workspace-navigation" onClick={() => setOpen(!open)} onKeyDown={(event) => {
        if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); }
      }}>Menu</button>
    <nav ref={navigation} id="workspace-navigation" aria-label="Main navigation" data-expanded={open} data-collapsed={collapsed} suppressHydrationWarning
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open || (event.target instanceof Element && event.target.closest("dialog"))) return;
        setOpen(false);
        if (toggle.current?.getClientRects().length) toggle.current.focus();
      }}>
      <FirstPaint layout="sidebar" storageKey={sidebarPreferenceKey} />
      {children}
    </nav>
    <button type="button" className="workspace-collapse-toggle" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-expanded={!collapsed} aria-controls="workspace-navigation" onClick={toggleSidebar}>
      <NavIcon name="collapse" />
      <span className="workspace-collapse-tooltip" aria-hidden="true">{collapsed ? "Expand sidebar" : "Collapse sidebar"}</span>
    </button>
  </>;
}
