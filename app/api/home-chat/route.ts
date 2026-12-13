import { aiModel, aiProviderAvailable } from "@/lib/ai-provider";
import { APICallError } from "ai";
import { traceAiSpan } from "@/lib/ai-model-trace";
import { z } from "zod";
import { runTracedAi } from "@/lib/ai-activity";
import type { AppDraftGuidance } from "@/lib/ai-activity-types";
import { chatMessageSchema, generateChatReply } from "@/lib/ai-chat";
import { chatContextSchema } from "@/lib/chat-context";
import { chatGuidanceForRun, chatPromptVersion, fileChatPromptVersion, tableChatPromptVersion } from "@/lib/ai-chat-evals";
import { extractChatFiles, readChatFileUpload } from "@/lib/ai-chat-files";
import { activeChatPromptPilot } from "@/lib/ai-chat-prompt-pilot";
import { appLinkAssessment, chatScoringPilot, scoreAppLink } from "@/lib/ai-chat-scoring";
import { chatModelRoutes, chatModelTier, liveChatRoutingVersion, runRoutedAi } from "@/lib/ai-model-routing";
import { chatEventsType, type ChatReplyEvent } from "@/lib/chat-reply-events";
import { tableChatContext } from "@/lib/dbt-tables";
import { tableIdentifier } from "@/lib/table-view";
import { processLandscape } from "@/lib/process-landscape";
import { processTitle } from "@/lib/process";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { canManageDomain, listPublishedProcesses, WorkflowError } from "@/lib/workflow";

const requestSchema = z.object({
  context: chatContextSchema.optional(),
  tableModel: z.string().regex(tableIdentifier).optional(),
  messages: z.array(chatMessageSchema).min(1).max(8),
  chatTurn: z.object({ number: z.number().int().positive().max(1_000_000), id: z.uuid().optional() }).strict().optional(),
  assessReply: z.boolean().optional(),
});

const privateReply = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to use AI chat." }, { status: 401 });
  const contentType = request.headers.get("content-type") ?? "";
  const multipart = /^multipart\/form-data\b/i.test(contentType);
  if (request.headers.get("sec-fetch-site") === "cross-site" || (multipart && !allowsWebMutation(request)))
    return new Response(null, { status: 403 });
  if (multipart && request.headers.get("x-workshape-chat-actor") !== actor.id)
    return Response.json({ error: "Your chat account changed. Reload Workshape before attaching files." },
      { status: 409, headers: privateReply });
  try {
    const upload = multipart ? await readChatFileUpload(request, contentType) : undefined;
    const body = requestSchema.safeParse(upload ? upload.input : await request.json().catch(() => null));
    const question = body.success ? body.data.messages.at(-1) : undefined;
    if (!body.success || question?.role !== "user") {
      return Response.json({ error: "Enter a question of up to 1,000 characters." }, { status: 400, headers: privateReply });
    }
    if (upload && body.data.tableModel) throw new WorkflowError("Clear the table context to attach files.");
    const table = body.data.tableModel ? tableChatContext(actor, body.data.tableModel) : undefined;
    if (!aiProviderAvailable()) return Response.json({ error: "Connect an OpenAI API key to use AI chat." }, { status: 503 });
    const messages = table ? [question] : body.data.messages;
    const routes = chatModelRoutes();
    const route = routes[upload ? "reasoning" : chatModelTier(messages, Boolean(table))];
    const pilot = !table && !upload && actor.role === "function_owner" ? activeChatPromptPilot(actor, liveChatRoutingVersion(routes)) : null;
    let modelUsed = route.model;
    let appliedPilot = pilot;
    let guidance: AppDraftGuidance | null = null;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
    const { result, traceId } = await runTracedAi(actor, "chat", null, async () => {
      const attachments = upload ? await extractChatFiles(upload.files, signal) : undefined;
      const workspace = table || upload ? { apps: [], departments: [], manageableDepartments: [] } : await traceAiSpan("load_catalog", () => {
        const apps = listPublishedProcesses().map((item) => ({ id: item.id,
          name: processTitle(item.definition.name), purpose: item.definition.purpose }));
        const departments = processLandscape(actor).departments;
        const manageableDepartments = departments.filter((department) => canManageDomain(actor, department.id));
        return { apps, departments, manageableDepartments };
      });
      const selected = await runRoutedAi(route, signal, async (model) => {
        modelUsed = model;
        // The comparison used the candidate without personal guidance or model fallback.
        appliedPilot = model === route.model ? pilot : null;
        guidance = table || upload || appliedPilot ? null : chatGuidanceForRun(actor, model);
        return generateChatReply({ model: aiModel(model), role: actor.role, messages, workspace, table, guidance, signal,
          experiment: appliedPilot?.experiment, attachments, context: table || upload ? undefined : body.data.context });
      });
      if (selected.output.handoff) {
        modelUsed = selected.output.handoff;
        guidance = null;
        appliedPilot = null;
      }
      return { ...selected.output, apps: workspace.apps };
    }, { chatTurn: body.data.chatTurn, modelRoute: () => ({ model: modelUsed, guidance,
      ...(appliedPilot ? { promptVersion: appliedPilot.version, promptPilotEventId: appliedPilot.id } : {}) }),
      evaluation: { promptVersion: upload ? fileChatPromptVersion : table ? tableChatPromptVersion : chatPromptVersion,
        check: (result) => result.checks } });
    const reply = { ...result.response, traceId, checks: result.checks, ...(appliedPilot ? { promptPilot: true as const } : {}) };
    const assessment = !table && !upload && reply.source === "ai" && body.data.assessReply && allowsWebMutation(request)
      ? appLinkAssessment(messages, result.apps, result.response, result.checks) : null;
    const judge = assessment && await chatScoringPilot();
    if (!assessment || !judge) return Response.json(reply, { headers: privateReply });

    const encoder = new TextEncoder();
    const controller = new AbortController();
    const assessmentSignal = AbortSignal.any([request.signal, controller.signal]);
    const stream = new ReadableStream<Uint8Array>({
      start(output) {
        function send(event: ChatReplyEvent) {
          output.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        }
        send({ type: "reply", reply });
        void scoreAppLink(assessment, judge, assessmentSignal).then((score) => {
          if (controller.signal.aborted) return;
          if (!assessmentSignal.aborted) send({ type: "assessment", assessment: score });
          output.close();
        }).catch(() => {
          if (!controller.signal.aborted) output.close();
        });
      },
      cancel() { controller.abort(); },
    });
    return new Response(stream, { headers: { ...privateReply, "Content-Type": chatEventsType, "X-Accel-Buffering": "no" } });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status, headers: privateReply });
    const status = APICallError.isInstance(error) ? error.statusCode : undefined;
    console.error("Workshape home chat failed.", { status: status ?? "unavailable" });
    const message = status === 401 || status === 403
      ? "The AI provider rejected the API key or model access. Check the provider settings."
      : status === 429 ? "The AI provider returned a usage limit error. Check provider usage or try again later."
        : "The AI provider could not answer. Try again.";
    return Response.json({ error: message }, { status: 502, headers: privateReply });
  }
}
