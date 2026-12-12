import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { Actor } from "./accounts";
import type { ChatChecks } from "./ai-activity-types";
import type { ChatMessage, ChatWorkspace, ResolvedChatReply } from "./ai-chat";
import { configuredModel, optionalModelId, savedJevPilot } from "./ai-settings";
import { appLinkJudgeRubric, appLinkJudgeState, type AppLinkLabel } from "./ai-app-link-assessment";
import { appLinkHoldout } from "./ai-chat-calibration-fixtures";
import { assessReply, chatJudgeAvailable, type JevRubric, type SyntheticJudgeState } from "./ai-chat-judge";
import { jevCalibrationById } from "./ai-jev-calibration";
import { db } from "./db";
import { WorkflowError } from "./workflow";

const judgeApproval = z.object({
  split: z.literal("holdout"),
  datasetFingerprint: z.string(),
  reference: z.literal("reviewed labels supplied by operator"),
  rubric: z.literal(appLinkJudgeRubric.version),
  examples: z.number().int().positive(),
  trials: z.number().int().min(1).max(3),
  judges: z.object({ jev: z.object({
    attempts: z.number().int().positive(), scored: z.number().int().positive(), correct: z.number().int().nonnegative(),
    badHighScores: z.literal(0), unresolvedScored: z.literal(0), models: z.tuple([z.string()]),
  }) }),
});

function passingReport(input: unknown, model: string) {
  const parsed = judgeApproval.safeParse(input);
  if (!parsed.success) return null;
  const { examples, trials, datasetFingerprint, judges: { jev } } = parsed.data;
  const pass = datasetFingerprint === appLinkHoldout.datasetFingerprint && examples === appLinkHoldout.examples.length &&
    jev.models[0] === model && jev.attempts === examples * trials &&
    jev.correct <= jev.scored && jev.scored <= jev.attempts &&
    jev.correct / jev.scored >= 0.85 && jev.scored / jev.attempts >= 0.7;
  return pass ? parsed.data : null;
}

export function approvedJevReport(input: unknown, model: string) {
  return Boolean(passingReport(input, model));
}

type PilotRow = ReturnType<typeof savedJevPilot>;

async function pilotReport(saved: PilotRow) {
  const path = process.env.WORKSHAPE_JEV_PILOT_REPORT?.trim();
  if (!saved?.report && !path) return { source: null, report: null };
  const source = saved?.report ? "saved" : "environment";
  try {
    const report: unknown = JSON.parse(saved?.report ?? await readFile(/* turbopackIgnore: true */ path!, "utf8"));
    return { source, report };
  } catch {
    return { source, report: null };
  }
}

export async function chatScoringPilot() {
  const saved = savedJevPilot();
  if (saved?.enabled === 0) return null;
  const model = saved?.model ?? configuredModel(process.env.WORKSHAPE_JEV_MODEL);
  if (!model || (!saved?.report && !process.env.WORKSHAPE_JEV_PILOT_REPORT?.trim()) || !chatJudgeAvailable()) return null;
  const { report } = await pilotReport(saved);
  return approvedJevReport(report, model) ? model : null;
}

export async function jevPilotSettings(actor: Actor) {
  if (actor.role !== "function_owner") throw new WorkflowError("AI settings are unavailable.", 404);
  const saved = savedJevPilot();
  const model = saved?.model ?? configuredModel(process.env.WORKSHAPE_JEV_MODEL);
  const { source, report } = await pilotReport(saved);
  const passing = model ? passingReport(report, model) : null;
  const enabled = saved ? saved.enabled === 1 : Boolean(passing);
  return { model: saved?.model ?? "", effectiveModel: model ?? "jev-latest", enabled, source, passing: passing?.judges.jev ?? null,
    revision: saved?.revision ?? 0 };
}

const pilotInput = z.object({
  model: optionalModelId, enabled: z.boolean(), revision: z.number().int().nonnegative(), report: z.unknown().optional(),
  calibrationRunId: z.uuid().optional(),
}).strict();

export async function saveJevPilot(actor: Actor, input: unknown) {
  if (actor.role !== "function_owner") throw new WorkflowError("AI settings are unavailable.", 404);
  const parsed = pilotInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Enter a valid Jev model ID and pilot setting.", 400);
  const { model, enabled, revision, report, calibrationRunId } = parsed.data;
  const saved = savedJevPilot();
  const stale = () => new WorkflowError("Jev pilot settings changed. Reload the settings before saving.", 409);
  if (revision !== (saved?.revision ?? 0)) throw stale();
  const selectedModel = model || configuredModel(process.env.WORKSHAPE_JEV_MODEL);
  if (calibrationRunId && report !== undefined) throw new WorkflowError("Choose a saved run or an uploaded report.", 400);
  const calibrationRun = calibrationRunId ? jevCalibrationById(actor, calibrationRunId) : null;
  if (calibrationRunId && !calibrationRun) throw new WorkflowError("Calibration report not found.", 404);
  const submittedReport = calibrationRun ? calibrationRun.report : report;
  const uploaded = submittedReport !== undefined && selectedModel ? passingReport(submittedReport, selectedModel) : null;
  if (submittedReport !== undefined && !uploaded)
    throw new WorkflowError("Choose a passing reviewed holdout report for this exact Jev model and the current app-link rubric.", 400);
  if (enabled) {
    if (!chatJudgeAvailable()) throw new WorkflowError("Add a working Jev API key before enabling the pilot.", 400);
    const selectedReport = uploaded ?? (await pilotReport(saved)).report;
    if (!selectedModel || !approvedJevReport(selectedReport, selectedModel))
      throw new WorkflowError("Add a passing reviewed holdout report for the selected Jev model before enabling scoring.", 400);
  }
  const result = db().prepare(`INSERT INTO ai_jev_pilot (id, model, enabled, report, revision, updated_by, updated_at)
    SELECT 1, ?, ?, ?, ?, ?, ? WHERE ? = COALESCE((SELECT revision FROM ai_jev_pilot WHERE id = 1), 0)
    ON CONFLICT(id) DO UPDATE SET model = excluded.model, enabled = excluded.enabled, report = excluded.report,
      revision = excluded.revision, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(model || null, Number(enabled), uploaded ? JSON.stringify(uploaded) : saved?.report ?? null, revision + 1, actor.id,
      new Date().toISOString(), revision);
  if (!result.changes) throw stale();
  return { revision: revision + 1 };
}

const namedLookup = /^(?:please )?(?:find|link|open|show me|where is|where can i find)\s+(?:the\s+)?(.+?)(?:[?.!])?$/i;
const normalized = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();

// The judge receives only fixed labels that describe the final, server-checked navigation.
export function appLinkAssessment(
  messages: readonly ChatMessage[], apps: ChatWorkspace["apps"], reply: ResolvedChatReply["response"], checks: ChatChecks,
): SyntheticJudgeState | null {
  const latest = messages.at(-1);
  if (latest?.role !== "user" || Object.values(checks).includes("failed")) return null;
  const lookup = namedLookup.exec(normalized(latest.content))?.[1];
  if (!lookup) return null;
  const named = apps.filter(({ name }) => lookup === normalized(name) ||
    lookup === `${normalized(name)} app` || lookup === `${normalized(name)} form`);
  if (named.length !== 1) return null;
  const target = named[0];
  const navigation = [...new Set(reply.links.map(({ id }): AppLinkLabel => id === target.id ? "Requested app" : "Different app"))];
  return appLinkJudgeState(navigation, Boolean(reply.clarification));
}

export async function scoreAppLink(state: SyntheticJudgeState, model: string, signal: AbortSignal) {
  const rubric: JevRubric = appLinkJudgeRubric;
  const result = await assessReply(state, signal, model, rubric);
  if (result.status === "unavailable" || result.model !== model)
    return { status: "unavailable" as const, score: null, reason: null };
  return { status: result.status, score: result.score,
    reason: result.reason ? rubric.reasons[result.reason] ?? null : null };
}

export type AppLinkScore = Awaited<ReturnType<typeof scoreAppLink>>;
