import { aiProviderAvailable } from "@/lib/ai-provider";
import { APICallError } from "ai";
import { suggestDocumentRegistryDetails } from "@/lib/document-registry-ai";
import { canSuggestRegistryDetails } from "@/lib/team-tools";
import { currentActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";
import { libraryToolManifest } from "@/lib/tool-manifests";

export async function POST(request: Request, { params }: RouteContext<"/api/team-documents/[domainId]/suggest">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to suggest document details." }, { status: 401 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const { domainId } = await params;
  try { canSuggestRegistryDetails(actor, domainId); }
  catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
  if (!aiProviderAvailable()) return Response.json({ error: "AI is unavailable. Enter registry details manually." }, { status: 503 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size || file.size > libraryToolManifest("document-registry").imports.document.max_bytes)
    return Response.json({ error: "Choose a file under 5 MB." }, { status: 400 });
  try {
    return Response.json(await suggestDocumentRegistryDetails(actor, domainId, file,
      AbortSignal.any([request.signal, AbortSignal.timeout(60_000)])));
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    const status = APICallError.isInstance(error) ? error.statusCode : undefined;
    console.error("Workshape registry suggestion failed.", { status: status ?? "unavailable" });
    return Response.json({ error: "AI could not read this file. Enter details manually or try again." }, { status: 502 });
  }
}
