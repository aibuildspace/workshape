import type { ReactNode } from "react";

export type IconArt = {
  tone: "blue" | "violet" | "teal" | "green" | "orange" | "rose" | "slate";
  art: ReactNode;
};

export const accent = "var(--icon-accent)";
export const paper = "var(--icon-paper)";

export function MinimalIcon({ icon, className }: { icon: IconArt; className: string }) {
  return <svg className={`minimal-icon ${className}`} data-tone={icon.tone} aria-hidden="true" viewBox="0 0 24 24"
    fill="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {icon.art}
  </svg>;
}
