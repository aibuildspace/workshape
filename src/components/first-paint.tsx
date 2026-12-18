"use client";

import { useSyncExternalStore } from "react";

// These small, fixed scripts run as the HTML is parsed. Only use them for
// presentation that depends on the browser. Keys are escaped HTML attributes.
// React takes over at hydration and uses layout effects on client navigations.
const scripts = {
  sidebar: `(() => {
    const script = document.currentScript;
    let expanded;
    try { expanded = localStorage.getItem(script.dataset.key); } catch {}
    try { expanded ??= sessionStorage.getItem(script.dataset.key); } catch {}
    script.parentElement.dataset.collapsed = String(expanded !== "true");
  })();`,
  greeting: `(() => {
    const hour = new Date().getHours();
    document.currentScript.previousElementSibling.textContent =
      hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  })();`,
  // Only restore the layout. The chat store validates and renders saved content.
  chat: `(() => {
    const script = document.currentScript;
    const panel = script.parentElement;
    try {
      const key = script.dataset.key;
      const saved = JSON.parse(sessionStorage.getItem(key + ":v2") ?? sessionStorage.getItem(key) ?? "null");
      if (!panel.classList.contains("ai-home")) {
        if (saved?.open !== true || !matchMedia("(min-width: 1100px)").matches) return;
        panel.open = true;
      }
      if (!saved?.messages?.length && !saved?.sent && !saved?.table) return;
      panel.dataset.restoring = "true";
      panel.dataset.empty = "false";
    } catch {}
  })();`,
  group: `(() => {
    const script = document.currentScript;
    try {
      const value = localStorage.getItem(script.dataset.key);
      if (value !== "open" && value !== "closed") return;
      const content = script.parentElement;
      content.hidden = value !== "open";
      content.parentElement.querySelector("button[aria-expanded]").setAttribute("aria-expanded", String(!content.hidden));
    } catch {}
  })();`,
};

const subscribe = () => () => {};
const client = () => false;
const server = () => true;

export function FirstPaint({ layout, storageKey }: { layout: keyof typeof scripts; storageKey?: string }) {
  const initial = useSyncExternalStore(subscribe, client, server);
  return initial ? <script data-key={storageKey} dangerouslySetInnerHTML={{ __html: scripts[layout] }} /> : null;
}
