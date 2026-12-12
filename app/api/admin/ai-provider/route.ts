import { saveAiApiKey } from "@/lib/ai-provider";
import { saveModelRouting } from "@/lib/ai-settings";
import { saveJevPilot } from "@/lib/ai-chat-scoring";
import { runJevHoldout } from "@/lib/ai-jev-calibration";
import { selectJevTuning, trainJevTuning } from "@/lib/ai-jev-tuning";
import { currentWebSession } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

export const maxDuration = 70;

const limit = 256 * 1024;

async function settingsBody(request: Request): Promise<unknown> {
  const tooLarge = () => new WorkflowError("AI settings and calibration reports are limited to 256 KB.", 413);
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        throw tooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  try { return JSON.parse(Buffer.concat(chunks, size).toString("utf8")); }
  catch { return null; }
}

export async function POST(request: Request) {
  const session = await currentWebSession();
  if (!session || session.impersonating || session.signedIn.role !== "function_owner")
    return Response.json({ error: "AI provider settings are unavailable." }, { status: 404 });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403 });
  const headers = { "Cache-Control": "no-store" };
  try {
    const body = await settingsBody(request);
    if (typeof body === "object" && body && !Array.isArray(body)) {
      const { action, ...input } = body as Record<string, unknown>;
      switch (action) {
        case "save":
          if (input.provider !== undefined && input.provider !== "openai" && input.provider !== "jev") break;
          return Response.json(saveAiApiKey(session.signedIn, input.apiKey, input.provider), { headers });
        case "routing":
          return Response.json(saveModelRouting(session.signedIn, input), { headers });
        case "jev-pilot":
          return Response.json(await saveJevPilot(session.signedIn, input), { headers });
        case "jev-calibration":
          return Response.json(await runJevHoldout(session.signedIn, input, request.signal), { status: 201, headers });
        case "jev-tuning":
          return Response.json(await trainJevTuning(session.signedIn, input, request.signal), { status: 201, headers });
        case "jev-tuning-selection":
          return Response.json(selectJevTuning(session.signedIn, input), { headers });
      }
    }
    return Response.json({ error: "Choose valid AI settings to save." }, { status: 400, headers });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status, headers });
    throw error;
  }
}
