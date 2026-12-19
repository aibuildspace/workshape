import type { CaseView } from "./case-table";

export type WorkOrigin = { from: CaseView | "home" | "desk"; return?: string };

export function withWorkOrigin(href: string, origin?: WorkOrigin) {
  if (!origin) return href;
  const url = new URL(href, "http://localhost");
  url.searchParams.set("from", origin.from);
  if (origin.return) url.searchParams.set("return", origin.return);
  else url.searchParams.delete("return");
  return url.pathname + url.search + url.hash;
}
