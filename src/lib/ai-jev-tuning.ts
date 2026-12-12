import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { calibrationReviewMaterials, reviewedCalibrationLabels } from "./ai-chat-calibration";
import { calibrationExamples, type CalibrationExample } from "./ai-chat-calibration-fixtures";
import { chatJudgeAvailable, observeJevReply, taskFitJudgeRubric, type ActiveJevTuning, type TaskFitScore } from "./ai-chat-judge";
import { calibrateJevScore, confidentJevScore, fitJevScores, jevFitVersion, type JevScoreProfile } from "./ai-jev-fit";
import { jevModel, optionalModelId } from "./ai-settings";
import { db } from "./db";
import { WorkflowError } from "./workflow";

// The example shown in chat is outside both the training and the holdout corpus.
const development = calibrationExamples("development").filter(({ id }) => !id.startsWith("monitor-location-"));
const holdout = calibrationExamples("holdout");
export const jevTuningMaterials = {
  development: calibrationReviewMaterials("development", development),
  holdout: calibrationReviewMaterials("holdout", holdout),
};

const runInput = z.object({ model: optionalModelId, developmentLabels: z.unknown(), holdoutLabels: z.unknown() }).strict();
const selectionInput = z.object({ runId: z.uuid().nullable(), revision: z.number().int().nonnegative() }).strict();
type Labels = Readonly<Record<string, TaskFitScore>>;
type Observation = Awaited<ReturnType<typeof observeJevReply>>;
type TuningMetrics = { attempts: number; scored: number; correct: number; badHighScores: number };
type HoldoutScore = { id: string; expected: TaskFitScore; available: boolean; base: TaskFitScore | null; tuned: TaskFitScore | null };
type TuningReport = {
  version: string;
  rubric: string;
  developmentFingerprint: string;
  holdoutFingerprint: string;
  requestedModel: string;
  model: string | null;
  developmentAvailable: number;
  developmentTotal: number;
  base: TuningMetrics;
  tuned: TuningMetrics | null;
  holdoutScores?: HoldoutScore[];
  profile: JevScoreProfile | null;
  decision: "eligible" | "insufficient_data" | "model_mismatch" | "holdout_failed";
};
type RunRow = { id: string; startedAt: string; ordinal: number; report: string };
type TuningRun = Omit<RunRow, "report"> & { report: TuningReport };
const runPageSize = 5;

function requireOwner(actor: Actor) {
  if (actor.role !== "function_owner") throw new WorkflowError("Jev tuning is unavailable.", 404);
}

async function collect(examples: CalibrationExample[], labels: Labels, model: string, signal: AbortSignal) {
  const rows: Array<{ id: string; expected: TaskFitScore; observation: Observation }> = [];
  for (let index = 0; index < examples.length; index += 4) {
    signal.throwIfAborted();
    rows.push(...await Promise.all(examples.slice(index, index + 4).map(async ({ id, state }) =>
      ({ id, expected: labels[id], observation: await observeJevReply(state, signal, model) }))));
  }
  signal.throwIfAborted();
  return rows;
}

function holdoutScores(rows: Awaited<ReturnType<typeof collect>>, profile: JevScoreProfile | null): HoldoutScore[] {
  return rows.map(({ id, expected, observation }) => {
    if (observation.status !== "available" || !observation.model)
      return { id, expected, available: false, base: null, tuned: null };
    const { probabilities } = observation;
    return { id, expected, available: true, base: confidentJevScore(probabilities),
      tuned: profile ? confidentJevScore(calibrateJevScore(probabilities, profile)) : null };
  });
}

function metrics(rows: HoldoutScore[], scorer: "base" | "tuned"): TuningMetrics {
  const totals = { attempts: rows.length, scored: 0, correct: 0, badHighScores: 0 };
  for (const row of rows) {
    const { expected } = row;
    const score = row[scorer];
    if (score === null) continue;
    totals.scored++;
    if (score === expected) totals.correct++;
    if (score === 3 && expected === 1) totals.badHighScores++;
  }
  return totals;
}

function meetsHoldout(base: TuningMetrics, tuned: TuningMetrics) {
  return tuned.correct > base.correct && tuned.scored / tuned.attempts >= 0.7 &&
    tuned.correct / tuned.scored >= 0.8 && tuned.correct * base.scored >= base.correct * tuned.scored && tuned.badHighScores === 0;
}

function compatible(report: TuningReport) {
  return report.version === jevFitVersion && report.rubric === taskFitJudgeRubric.version &&
    report.developmentFingerprint === jevTuningMaterials.development.template.datasetFingerprint &&
    report.holdoutFingerprint === jevTuningMaterials.holdout.template.datasetFingerprint;
}

function qualified(run: TuningRun | null): ActiveJevTuning | null {
  if (!run) return null;
  const { id, report } = run;
  if (!compatible(report) || report.decision !== "eligible" || !report.profile || !report.model) return null;
  return { id, model: report.model, profile: report.profile };
}

export async function trainJevTuning(actor: Actor, input: unknown, requestSignal: AbortSignal) {
  requireOwner(actor);
  const parsed = runInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose a Jev model and both sets of reviewed labels.", 400);
  const { developmentLabels, holdoutLabels } = parsed.data;
  function reviewed(raw: unknown, split: keyof typeof jevTuningMaterials, examples: CalibrationExample[]) {
    const { datasetFingerprint, rubricVersion } = jevTuningMaterials[split].template;
    try { return reviewedCalibrationLabels(raw, examples, datasetFingerprint, rubricVersion); }
    catch (error) {
      throw new WorkflowError(`${split === "development" ? "Development" : "Holdout"} labels. ${error instanceof Error ? error.message :
        "Upload reviewed labels."}`, 400);
    }
  }
  const training = reviewed(developmentLabels, "development", development);
  const evaluation = reviewed(holdoutLabels, "holdout", holdout);
  if (!chatJudgeAvailable()) throw new WorkflowError("Add a Jev API key before training.", 503);
  const model = parsed.data.model || jevModel() || "jev-latest";
  const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(65_000)]);
  if (signal.aborted) throw new WorkflowError("Jev tuning stopped.", 409);
  const now = Date.now();
  const id = randomUUID();
  const claim = db().prepare(`INSERT INTO ai_jev_tuning_runs (id, actor_id, status, started_at)
    SELECT ?, ?, 'running', ? WHERE NOT EXISTS (
      SELECT 1 FROM ai_jev_tuning_runs WHERE actor_id = ? AND status = 'running' AND started_at > ?
    )`).run(id, actor.id, new Date(now).toISOString(), actor.id, new Date(now - 75_000).toISOString());
  if (!claim.changes) throw new WorkflowError("Jev tuning is already in progress for your account.", 409);
  try {
    const samples = await collect(development, training, model, signal);
    const trainingRows = samples.flatMap(({ expected, observation }) =>
      observation.status === "available" && observation.model ? [{ expected, probabilities: observation.probabilities }] : []);
    const profile = fitJevScores(trainingRows);
    const comparisons = await collect(holdout, evaluation, model, signal);
    const versions = new Set([...samples, ...comparisons].flatMap(({ observation }) =>
      observation.status === "available" ? [observation.model] : []));
    const resolved = versions.size === 1 ? [...versions][0] : null;
    const consistent = resolved && resolved !== "jev-latest" && resolved !== "jev-preview" &&
      (resolved === model || model === "jev-latest" || model === "jev-preview");
    const scores = holdoutScores(comparisons, profile);
    const base = metrics(scores, "base");
    const tuned = profile ? metrics(scores, "tuned") : null;
    const decision = !profile ? "insufficient_data" : !consistent ? "model_mismatch"
      : tuned && meetsHoldout(base, tuned) ? "eligible" : "holdout_failed";
    const report: TuningReport = {
      version: jevFitVersion, rubric: taskFitJudgeRubric.version, requestedModel: model, model: consistent ? resolved : null,
      developmentFingerprint: jevTuningMaterials.development.template.datasetFingerprint,
      holdoutFingerprint: jevTuningMaterials.holdout.template.datasetFingerprint,
      developmentAvailable: trainingRows.length, developmentTotal: development.length,
      base, tuned, holdoutScores: scores, profile, decision,
    };
    db().prepare("UPDATE ai_jev_tuning_runs SET status = 'completed', report = ? WHERE id = ? AND actor_id = ?")
      .run(JSON.stringify(report), id, actor.id);
    return { id };
  } catch (error) {
    db().prepare("UPDATE ai_jev_tuning_runs SET status = 'stopped' WHERE id = ? AND actor_id = ?").run(id, actor.id);
    if (signal.aborted) throw new WorkflowError("Jev tuning stopped. You can run it again.", 409);
    throw error;
  }
}

function readRun(row: RunRow): TuningRun {
  return { ...row, report: JSON.parse(row.report) as TuningReport };
}

function completedRun(actorId: string, id: string): TuningRun | null {
  const row = db().prepare(`SELECT id, started_at AS startedAt, rowid AS ordinal, report FROM ai_jev_tuning_runs
    WHERE actor_id = ? AND id = ? AND status = 'completed'`).get(actorId, id) as RunRow | undefined;
  return row ? readRun(row) : null;
}

function summarizeRun({ id, startedAt, report }: TuningRun) {
  const { requestedModel, model, base, tuned, developmentAvailable, developmentTotal } = report;
  const scores = tuned ? report.holdoutScores : null;
  return {
    id, startedAt, requestedModel, model, base, tuned, developmentAvailable, developmentTotal,
    decision: compatible(report) ? report.decision : "outdated" as const,
    changes: scores ? {
      improved: scores.filter(({ expected, base, tuned }) => tuned === expected && base !== expected).length,
      regressed: scores.filter(({ expected, base, tuned }) => base === expected && tuned !== expected).length,
    } : null,
  };
}

export function listJevTuningRuns(actor: Actor, before?: string) {
  requireOwner(actor);
  if (before !== undefined && !z.uuid().safeParse(before).success)
    throw new WorkflowError("Choose a valid tuning history position.", 400);
  const cursor = before ? completedRun(actor.id, before) : null;
  if (before && !cursor) throw new WorkflowError("Tuning history position not found.", 404);
  const startedAt = cursor?.startedAt ?? null;
  const rows = db().prepare(`SELECT id, started_at AS startedAt, rowid AS ordinal, report FROM ai_jev_tuning_runs
    WHERE actor_id = ? AND status = 'completed' AND (? IS NULL OR (started_at, rowid) < (?, ?))
    ORDER BY started_at DESC, rowid DESC LIMIT ?`).all(actor.id, startedAt, startedAt, cursor?.ordinal ?? null, runPageSize + 1) as RunRow[];
  const runs = rows.slice(0, runPageSize).map((row) => summarizeRun(readRun(row)));
  return { runs, nextBefore: rows.length > runPageSize ? runs.at(-1)!.id : null };
}

export function jevTuningRunReport(actor: Actor, id: string) {
  requireOwner(actor);
  const run = z.uuid().safeParse(id).success ? completedRun(actor.id, id) : null;
  return run ? { id: run.id, startedAt: run.startedAt, ...run.report } : null;
}

function selection(actorId: string) {
  return db().prepare("SELECT run_id AS runId, revision FROM ai_jev_tuning_selection WHERE actor_id = ?").get(actorId) as
    { runId: string | null; revision: number } | undefined;
}

export function activeJevTuning(actor: Actor) {
  requireOwner(actor);
  const id = selection(actor.id)?.runId;
  return id ? qualified(completedRun(actor.id, id)) : null;
}

export function jevTuningSettings(actor: Actor) {
  requireOwner(actor);
  const saved = selection(actor.id);
  const selectedRun = saved?.runId ? completedRun(actor.id, saved.runId) : null;
  const active = qualified(selectedRun);
  const history = listJevTuningRuns(actor);
  return {
    revision: saved?.revision ?? 0,
    active: active && selectedRun ? { id: active.id, model: active.model, startedAt: selectedRun.startedAt } : null,
    history,
  };
}

export function selectJevTuning(actor: Actor, input: unknown) {
  requireOwner(actor);
  const parsed = selectionInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose a tuning run or base Jev.", 400);
  const { runId, revision } = parsed.data;
  if (runId && !qualified(completedRun(actor.id, runId)))
    throw new WorkflowError("This tuning run is unavailable or did not pass the holdout.", 404);
  const saved = db().prepare(`INSERT INTO ai_jev_tuning_selection (actor_id, run_id, revision)
    SELECT ?, ?, ? WHERE ? = COALESCE((SELECT revision FROM ai_jev_tuning_selection WHERE actor_id = ?), 0)
    ON CONFLICT(actor_id) DO UPDATE SET run_id = excluded.run_id, revision = excluded.revision`)
    .run(actor.id, runId, revision + 1, revision, actor.id);
  if (!saved.changes) throw new WorkflowError("Jev tuning changed. Reload the settings before saving.", 409);
  return { revision: revision + 1 };
}
