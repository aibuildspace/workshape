import { useEffect } from "react";

let dirtyEditors = 0;

export function hasUnsavedDraft() {
  return dirtyEditors > 0;
}

export function useUnsavedDraftWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;

    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }

    function confirmLinkNavigation(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;

      const destination = new URL(link.href);
      const current = window.location;
      if (destination.origin !== current.origin || (destination.pathname === current.pathname && destination.search === current.search)) return;

      if (!window.confirm("Leave this editor? Unsaved changes will be lost.")) event.preventDefault();
    }

    dirtyEditors++;
    window.addEventListener("beforeunload", warnBeforeUnload);
    // Capture the click before Next.js handles navigation at the app root.
    document.addEventListener("click", confirmLinkNavigation, true);
    return () => {
      dirtyEditors--;
      window.removeEventListener("beforeunload", warnBeforeUnload);
      document.removeEventListener("click", confirmLinkNavigation, true);
    };
  }, [dirty]);
}
