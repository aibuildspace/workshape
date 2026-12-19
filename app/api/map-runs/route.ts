import { z } from "zod";
import { checkMapHealth } from "@/lib/map-health";
import { changeMapRun, runCommand } from "@/lib/map-runs";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const command = z.union([runCommand, z.object({ action: z.literal("health"), mapId: z.uuid(), revision: z.number().int().positive() }).strict()]);
export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again." }, { status: 401 });
  if (!allowsWebMutation(request) || request.headers.get("x-workshape-actor") !== actor.id)
    return Response.json({ error: "Reload to verify your account." }, { status: 403 });
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Review the run details and try again." }, { status: 400 });
  const input = parsed.data;
  try {
    const result = input.action === "health" ? { findings: await checkMapHealth(actor, input.mapId, input.revision,
      AbortSignal.any([request.signal, AbortSignal.timeout(40000)])) } : changeMapRun(actor, input);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: input.action === "health" ? "AI could not finish the check. Retry or use the manual checks." :
      "Could not update this run. Reload to check its status." }, { status: 502 });
  }
}
