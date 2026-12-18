import { z } from "zod";
import { approveDepartmentMap, newDepartmentMap, saveDepartmentMap } from "@/lib/department-process-maps";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start") }).strict(),
  z.object({ action: z.literal("save"), mapId: z.uuid().nullable(), revision: z.number().int().nonnegative(), map: z.unknown() }),
  z.object({ action: z.literal("approve"), mapId: z.uuid(), revision: z.number().int().positive() }),
]);

export async function POST(request: Request, { params }: RouteContext<"/api/department-map/[domainId]">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to edit the map." }, { status: 401 });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403 });
  const { domainId } = await params;
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success || !z.uuid().safeParse(domainId).success)
    return Response.json({ error: "Review the map request and try again." }, { status: 400 });
  try {
    if (body.data.action === "start") return Response.json(newDepartmentMap(actor, domainId, "editor"));
    return Response.json(body.data.action === "save"
      ? saveDepartmentMap(actor, domainId, body.data.mapId, body.data.revision, body.data.map)
      : approveDepartmentMap(actor, domainId, body.data.mapId, body.data.revision));
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
