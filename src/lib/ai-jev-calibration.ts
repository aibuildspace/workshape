import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { calibrationReport, reviewedCalibrationLabels, runCalibrationTrials } from "./ai-chat-calibration";
import { appLinkHoldout } from "./ai-chat-calibration-fixtures";
import { assessReply, chatJudgeAvailable } from "./ai-chat-judge";
import { jevModel, optionalModelId } from "./ai-settings";
import { db } from "./db";
import { WorkflowError } from "./workflow";

const runInput = z.object({ model: optionalModelId, trials: z.number().int().min(1).max(3), labels: z.unknown() }).strict();
type StoredReport = {
  split: "holdout";
  datasetFingerprint: string;
  reference: "reviewed labels supplied by operator";
  rubric: string;
  examples: number;
  trials: number;
  judges: { jev: ReturnType<typeof calibrationReport> };
};

function requireOwner(actor: Actor) {
  if (actor.role !== "function_owner") throw new WorkflowError("Jev calibration is unavailable.", 404);
}

export async function runJevHoldout(actor: Actor, input: unknown, requestSignal: AbortSignal) {
  requireOwner(actor);
  const parsed = runInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose a Jev model, trial count, and reviewed labels.", 400);
  const { trials, labels: rawLabels } = parsed.data;
  const { examples, datasetFingerprint, rubric } = appLinkHoldout;
  let labels: ReturnType<typeof reviewedCalibrationLabels>;
  try { labels = reviewedCalibrationLabels(rawLabels, examples, datasetFingerprint, rubric.version); }
  catch (error) { throw new WorkflowError(error instanceof Error ? error.message : "Upload reviewed holdout labels.", 400); }
  if (!chatJudgeAvailable()) throw new WorkflowError("Add a Jev API key before running calibration.", 503);
  const model = parsed.data.model || jevModel() || "jev-latest";
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(65_000)]);
  const now = Date.now();
  const id = randomUUID();
  if (signal.aborted) throw new WorkflowError("Calibration stopped.", 409);
  // The time limit lets a new run start after an interrupted server process.
  const claim = db().prepare(`INSERT INTO ai_jev_calibration_runs (id, actor_id, model, status, started_at)
    SELECT ?, ?, ?, 'running', ? WHERE NOT EXISTS (
      SELECT 1 FROM ai_jev_calibration_runs WHERE actor_id = ? AND status = 'running' AND started_at > ?
    )`).run(id, actor.id, model, new Date(now).toISOString(), actor.id, new Date(now - 75_000).toISOString());
  if (!claim.changes) throw new WorkflowError("A holdout run is already in progress.", 409);

  try {
    const attempts = await runCalibrationTrials(examples, trials, async (state) => {
      const result = await assessReply(state, signal, model, rubric);
      return result.status === "unavailable"
        ? { ...result, score: null, model: null, inputTokens: null, outputTokens: null }
        : result;
    }, signal);
    const report: StoredReport = { split: "holdout", datasetFingerprint, reference: "reviewed labels supplied by operator",
      rubric: rubric.version, examples: examples.length, trials, judges: { jev: calibrationReport(examples, attempts, trials, labels) } };
    db().prepare("UPDATE ai_jev_calibration_runs SET status = 'completed', completed_at = ?, report = ? WHERE id = ? AND actor_id = ?")
      .run(new Date().toISOString(), JSON.stringify(report), id, actor.id);
    return { id };
  } catch (error) {
    db().prepare("UPDATE ai_jev_calibration_runs SET status = 'stopped', completed_at = ? WHERE id = ? AND actor_id = ?")
      .run(new Date().toISOString(), id, actor.id);
    if (signal.aborted) throw new WorkflowError("Calibration stopped. You can run it again.", 409);
    throw error;
  }
}

function completedJevRun(actor: Actor, id?: string) {
  requireOwner(actor);
  const row = db().prepare(`SELECT id, model, completed_at AS completedAt, report FROM ai_jev_calibration_runs
    WHERE actor_id = ? AND status = 'completed' AND (? IS NULL OR id = ?)
    ORDER BY started_at DESC, rowid DESC LIMIT 1`).get(actor.id, id ?? null, id ?? null) as
      { id: string; model: string; completedAt: string; report: string } | undefined;
  if (!row) return null;
  return { ...row, report: JSON.parse(row.report) as StoredReport };
}

export function latestJevCalibration(actor: Actor) {
  return completedJevRun(actor);
}

export function jevCalibrationById(actor: Actor, id: string) {
  return completedJevRun(actor, id);
}
