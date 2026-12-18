import { z } from "zod";
import { downloadMapFile } from "@/lib/department-process-maps";
import { mapFileNames } from "@/lib/map-markdown";
import { currentActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

const fileRequest = z.object({ domainId: z.uuid(), mapId: z.uuid(), revision: z.coerce.number().int().positive(), name: z.enum(mapFileNames) });

export async function GET(request: Request, { params }: RouteContext<"/api/department-map/[domainId]/files/[name]">) {
  const actor = await currentActor();
  if (!actor) return new Response("Sign in to download this map.", { status: 401 });
  const search = new URL(request.url).searchParams;
  const input = fileRequest.safeParse({ ...await params, mapId: search.get("mapId"), revision: search.get("revision") });
  if (!input.success) return new Response("Invalid map file.", { status: 400 });
  const { domainId, mapId, revision, name } = input.data;
  try {
    return new Response(downloadMapFile(actor, domainId, mapId, revision, name), { headers: {
      "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    if (error instanceof WorkflowError) return new Response(error.message, { status: error.status });
    throw error;
  }
}
