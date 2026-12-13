import type { AiActivity } from "@/lib/ai-activity";
import type { DisplaySpan } from "./trace-hierarchy";

export function traceValidationMessage(row: AiActivity) {
  if (row.errorCategory !== "validation") return null;
  if (row.spans.some(({ kind, status }) => kind === "read_source" && status === "failed"))
    return "The source document could not be prepared. Check the file and your access.";
  if (row.spans.some(({ kind, status }) => kind === "check_evidence" && status === "failed"))
    return "Workshape could not verify the response against its source evidence.";
  return "The result failed Workshape’s output checks.";
}

export function traceFailureTarget(spans: DisplaySpan[], category: AiActivity["errorCategory"]) {
  const failures = spans.filter(({ status }) => status === "failed");
  const operation = failures.find(({ kind }) => kind === "operation");
  const specific = category === "provider" ? failures.filter(({ kind }) => kind === "provider") :
    category === "validation" ? failures.filter(({ kind }) => kind === "validate_output" || kind === "check_draft" || kind === "check_evidence" || kind === "read_source") :
      failures;
  if (!specific.length) return operation;

  const byId = new Map(spans.map((span) => [span.id, span]));
  const ancestors = new Set<number>();
  for (const span of specific) {
    let parent = byId.get(span.parentId);
    while (parent && !ancestors.has(parent.id)) {
      ancestors.add(parent.id);
      parent = byId.get(parent.parentId);
    }
  }
  return specific.filter(({ id }) => !ancestors.has(id)).sort((a, b) =>
    (b.offsetMs + b.durationMs) - (a.offsetMs + a.durationMs) || b.id - a.id)[0] ?? operation;
}
