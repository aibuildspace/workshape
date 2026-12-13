"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A dropdown disclosure. Inline forms and history sections remain ordinary details. */
export function MenuDisclosure({ className, children }: { className: string; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function dismissOutside(event: Event) {
      const node = menu.current;
      if (node?.open && event.target instanceof Node && !node.contains(event.target)) node.open = false;
    }
    function dismissWithEscape(event: KeyboardEvent) {
      const node = menu.current;
      if (!node?.open || event.key !== "Escape" || event.defaultPrevented) return;
      node.open = false;
      event.preventDefault();
      event.stopPropagation();
      node.querySelector("summary")?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("focusin", dismissOutside);
    document.addEventListener("keydown", dismissWithEscape, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside);
      document.removeEventListener("keydown", dismissWithEscape, true);
    };
  }, []);

  return <details ref={menu} className={className} name="workshape-dropdown" onClick={(event) => {
    const action = event.target instanceof Element && event.target.closest("a[href], button");
    if (action && event.currentTarget.contains(action)) event.currentTarget.open = false;
  }}>{children}</details>;
}
