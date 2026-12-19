import type { AiActivity } from "@/lib/ai-activity";
import { aiActivityKinds, type ChatChecks } from "@/lib/ai-activity-types";
import { workspaceSkill } from "@/lib/workspace-skills";

const timeFormat = new Intl.DateTimeFormat("en-AU", {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit",
  timeZone: "Australia/Sydney",
});

export const date = (value: string) => timeFormat.format(new Date(value));
export const duration = (ms: number | null) => ms === null ? "—" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`;
export const number = new Intl.NumberFormat("en-AU");

export function traceTitle(row: AiActivity) {
  if (row.kind === "chat" && row.promptVersion?.startsWith("report-builder-")) return "AI report builder";
  const skillId = row.promptVersion?.match(/^skill-(.+)-v\d+$/)?.[1];
  if (skillId && row.kind === "document_details") return workspaceSkill(skillId)?.name ?? "Workspace skill";
  if (row.kind === "setup" && row.promptVersion?.startsWith("hris-policy-")) return "HRIS policy review";
  if (row.kind === "setup" && row.promptVersion?.startsWith("recruitment-design-")) return "Recruitment page design";
  if (row.kind === "setup" && row.promptVersion?.startsWith("lifecycle-checklist-")) return "HR checklist";
  if (row.kind === "chat" && row.promptVersion?.startsWith("finance-dashboard-")) return "Dashboard layout";
  if (row.kind === "chat" && row.promptVersion?.startsWith("finance-analysis-")) return "Finance analysis";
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
