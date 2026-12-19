import { createHash } from "node:crypto";
import { APICallError } from "ai";
import type { ChatMessage } from "./ai-chat";
import { configuredModel, savedModelRouting } from "./ai-settings";

const defaults = { default: "gpt-6.2-sol", fast: "gpt-6-luna", reasoning: "gpt-6.3-astra" };
export type AiModelTier = "default" | "fast" | "reasoning";

export function defaultAiModel() {
  return aiModelRoute("default").model;
}

export function aiModelRoute(profile: AiModelTier) {
  return resolveModelRoute(profile, savedModelRouting());
}

function resolveModelRoute(profile: AiModelTier, saved: ReturnType<typeof savedModelRouting>) {
  const configuredDefault = saved?.defaultModel ?? configuredModel(process.env.OPENAI_MODEL);
  const baseline = configuredDefault ?? defaults.default;
  const override = profile === "fast" ? saved?.fastModel ?? configuredModel(process.env.OPENAI_FAST_MODEL) :
    profile === "reasoning" ? saved?.reasoningModel ?? configuredModel(process.env.OPENAI_REASONING_MODEL) : undefined;
  const model = override ?? configuredDefault ?? defaults[profile];
  return { model, fallback: model === baseline ? null : baseline };
}

export function chatModelRoutes() {
  const settings = savedModelRouting();
  return { default: resolveModelRoute("default", settings), fast: resolveModelRoute("fast", settings),
    reasoning: resolveModelRoute("reasoning", settings) };
}

export function liveChatRoutingVersion(routes: ReturnType<typeof chatModelRoutes>) {
  return `:live:${createHash("sha256").update(JSON.stringify(routes)).digest("hex")}`;
}

export function chatModelRoute(messages: readonly ChatMessage[], table: boolean) {
  return aiModelRoute(chatModelTier(messages, table));
}

export function chatModelTier(messages: readonly ChatMessage[], table: boolean): AiModelTier {
  if (table) return "fast";
  const text = messages.at(-1)?.content ?? "";
  const recentRequest = messages.slice(-5).filter(({ role }) => role === "user").map(({ content }) => content).join(" ");
  const authoring = /\b(?:create|draft|design|build|map|set up|plan|rewrite)\b.{0,100}\b(?:app|process|map|agent|workflow|routing|review|form)\b/i;
  const analysis = /\b(?:compare|trade[- ]?offs|debug|reason through|evaluate|step by step|edge cases|exception paths)\b/i;
  if (text.length > 350 || authoring.test(recentRequest) || analysis.test(text)) return "reasoning";
  if (messages.length === 1 && text.length <= 160 && /^(?:what (?:is|does|are)|where (?:is|are|can)|find |link |show |open |list |calculate )/i.test(text))
    return "fast";
  return "default";
}

export async function runRoutedAi<T>(route: ReturnType<typeof aiModelRoute>, signal: AbortSignal,
  run: (selectedModel: string) => Promise<T>) {
  try {
    return { model: route.model, output: await run(route.model) };
  } catch (error) {
    if (!route.fallback || signal.aborted || !APICallError.isInstance(error) || error.statusCode !== 404) throw error;
    const model = route.fallback;
    return { model, output: await run(model) };
  }
}
