import { AsyncLocalStorage } from "node:async_hooks";
import { APICallError, generateText, wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import type { AiProviderCall, AiSpanKind, AiTraceSpan } from "./ai-activity-types";

export const aiTraceContext = new AsyncLocalStorage<{ started: number; parentId: number; spans: AiTraceSpan[] }>();

export async function traceAiSpan<T>(kind: AiSpanKind, work: (span?: AiTraceSpan) => T | PromiseLike<T>): Promise<T> {
  const trace = aiTraceContext.getStore();
  if (!trace) return work();

  const span: AiTraceSpan = {
    id: trace.spans.length + 1, parentId: trace.parentId, kind,
    offsetMs: Math.round(performance.now() - trace.started), durationMs: 0, status: "failed",
  };
  trace.spans.push(span);
  try {
    const result = await aiTraceContext.run({ ...trace, parentId: span.id }, () => work(span));
    span.status = "succeeded";
    return result;
  } finally {
    span.durationMs = Math.round(performance.now() - trace.started) - span.offsetMs;
  }
}

export const generateTracedText: typeof generateText = (options) =>
  traceAiSpan("generate", async () => {
    const output = options.output;
    let parsed = false;
    const result = await generateText({
      ...options,
      output: output && {
        ...output,
        parseCompleteOutput: (...args: Parameters<typeof output.parseCompleteOutput>) => {
          parsed = true;
          return traceAiSpan("validate_output", () => output.parseCompleteOutput(...args));
        },
      },
    });
    if (output && !parsed) await traceAiSpan("validate_output", () => result.output);
    return result;
  });

function tokenCount(value: number | undefined) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

const modelTracing: LanguageModelMiddleware = {
  specificationVersion: "v4",
  wrapGenerate: ({ doGenerate, params }) => traceAiSpan("provider", async (span) => {
    if (!span) return doGenerate();
    const call: AiProviderCall = {
      responseModel: null, inputTokens: null, outputTokens: null, finishReason: null, httpStatus: null, failure: null,
    };
    span.provider = call;
    try {
      const response = await doGenerate();
      const model = response.response?.modelId;
      if (model && /^[\w.:-]{1,120}$/.test(model)) call.responseModel = model;
      call.inputTokens = tokenCount(response.usage.inputTokens.total);
      call.outputTokens = tokenCount(response.usage.outputTokens.total);
      call.finishReason = response.finishReason.unified;
      return response;
    } catch (error) {
      const status = APICallError.isInstance(error) ? error.statusCode : undefined;
      if (status && Number.isInteger(status) && status >= 100 && status <= 599) call.httpStatus = status;
      if (params.abortSignal?.aborted) {
        call.failure = params.abortSignal.reason?.name === "TimeoutError" ? "timeout" : "cancelled";
      }
      throw error;
    }
  }),
};

export function tracedLanguageModel(model: Parameters<typeof wrapLanguageModel>[0]["model"]) {
  return wrapLanguageModel({ model, middleware: modelTracing });
}
