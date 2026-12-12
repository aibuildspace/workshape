import { currentActor } from "@/lib/web-auth";
import { documentRegistryRows } from "@/lib/team-tools";
import { readDocumentList } from "@/lib/team-views";
import { WorkflowError } from "@/lib/workflow";

function cell(value: unknown) {
  const raw = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function GET(request: Request, { params }: RouteContext<"/api/team-documents/[domainId]/registry">) {
  const actor = await currentActor();
  if (!actor) return new Response(null, { status: 401 });
  const { domainId } = await params;
  const query = new URL(request.url).searchParams;
  const list = query.has("q") || query.has("status")
    ? readDocumentList(query.get("q") ?? undefined, query.get("status") ?? undefined, true) : undefined;
  try {
    const rows = documentRegistryRows(actor, domainId, list);
    const header = ["Reference", "Title", "Category", "Owner", "Review due", "Version", "Review status",
      "Archived", "Updated"];
    const csv = [header.map(cell).join(","), ...rows.map((row) => [row.referenceCode, row.title,
      row.category, row.ownerName, row.reviewDueDate, row.currentVersion, row.status,
      row.archivedAt ? "Yes" : "No", row.updatedAt].map(cell).join(","))].join("\r\n") + "\r\n";
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="document-registry.csv"',
      "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof WorkflowError) return new Response(null, { status: error.status });
    throw error;
  }
}
