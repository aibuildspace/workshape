import type { AiActivity } from "@/lib/ai-activity";
import { aiActivityKinds, type ChatChecks } from "@/lib/ai-activity-types";

const timeFormat = new Intl.DateTimeFormat("en-AU", {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
  timeZone: "Australia/Sydney",
});

export const date = (value: string) => timeFormat.format(new Date(value));
export const duration = (ms: number | null) => ms === null ? "—" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
export const number = new Intl.NumberFormat("en-AU");

export function traceTitle(row: AiActivity) {
  const name = aiActivityKinds[row.kind];
  return row.kind === "chat" && row.chatTurn !== null ? `${name} · Turn ${row.chatTurn}` : name;
}

export function chatCheckScore(checks: ChatChecks) {
  const results = Object.values(checks);
  return { passed: results.filter((result) => result === "passed").length,
    total: results.filter((result) => result !== "skipped").length };
}

export function traceStatus(row: AiActivity) {
  if (row.status === "succeeded") return "Succeeded";
  const failure = row.errorCategory === "provider" ?
    row.spans.findLast(({ kind }) => kind === "provider")?.provider?.failure : null;
  if (failure === "timeout") return "Timed out";
  if (failure === "cancelled") return "Cancelled";
  if (row.errorCategory === "provider") return "Provider failed";
  if (row.errorCategory === "validation") return "Validation failed";
  return "Failed";
}
