import { Output } from "ai";
import { z } from "zod";
import type { CalibrationExample } from "./ai-chat-calibration-fixtures";
import { calibrationExamples, calibrationFingerprint, type CalibrationSplit } from "./ai-chat-calibration-fixtures";
import { jevRubricVersion, taskFitJudgeRubric, type JevRubric, type SyntheticJudgeState, type TaskFitScore } from "./ai-chat-judge";
import { generateTracedText } from "./ai-model-trace";
import type { aiModel } from "./ai-provider";

const scoreSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const judgmentSchema = z.object({ score: scoreSchema.nullable() });
const labelsSchema = z.record(z.string(), scoreSchema);
const reviewSchema = z.object({ datasetFingerprint: z.string(), rubricVersion: z.string(),
  labels: z.record(z.string(), z.unknown()) }).strict();
export type CalibrationJudgment = {
  status: "scored" | "abstained" | "unavailable";
  score: TaskFitScore | null;
  model: string | null;
  durationMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
};
type Attempt = CalibrationJudgment & { id: string; trial: number };

export function calibrationReviewMaterials(split: CalibrationSplit, examples = calibrationExamples(split),
  rubric: JevRubric = taskFitJudgeRubric) {
  const datasetFingerprint = calibrationFingerprint(examples);
  const rubricVersion = rubric.version;
  return {
    sheet: { split, datasetFingerprint, rubricVersion, rubric: rubric.criteria, rules: rubric.rules,
      examples: examples.map(({ id, kind, state }) => ({ id, kind, ...state })) },
    template: { datasetFingerprint, rubricVersion, labels: Object.fromEntries(examples.map(({ id }) => [id, null])) },
  };
}

export function reviewedCalibrationLabels(raw: unknown, examples: readonly CalibrationExample[], fingerprint: string,
  rubricVersion: string = jevRubricVersion) {
  const parsed = reviewSchema.safeParse(raw);
  if (!parsed.success || parsed.data.datasetFingerprint !== fingerprint || parsed.data.rubricVersion !== rubricVersion)
    throw new Error("Review labels must match the selected fixture fingerprint and rubric version.");
  const { labels } = parsed.data;
  if (Object.keys(labels).length !== examples.length || examples.some(({ id }) => !Object.hasOwn(labels, id)))
    throw new Error("Enter exactly one score for each example in the review sheet.");
  const scores = labelsSchema.safeParse(labels);
  if (!scores.success) throw new Error("Enter a score from 1 to 3 for every example in the label template.");
  return scores.data;
}

export async function openAiSyntheticAssessment(model: ReturnType<typeof aiModel>, state: SyntheticJudgeState,
  rubric: JevRubric = taskFitJudgeRubric): Promise<CalibrationJudgment> {
  const started = performance.now();
  try {
    const { output, response, usage } = await generateTracedText({
      model,
      system: [rubric.question, ...rubric.rules, ...rubric.criteria.map((label, index) => `${index + 1}: ${label}`),
        "Return a single integer score from the rubric. Return null if the state is insufficient to assess the reply.",
      ].join("\n"),
      prompt: JSON.stringify(state),
      output: Output.object({ schema: judgmentSchema }),
      abortSignal: AbortSignal.timeout(12_000),
      maxRetries: 0,
    });
    return { status: output.score === null ? "abstained" : "scored", score: output.score,
      model: /^[\w.:-]{1,120}$/.test(response.modelId) ? response.modelId : null,
      durationMs: Math.round(performance.now() - started), inputTokens: usage.inputTokens ?? null, outputTokens: usage.outputTokens ?? null };
  } catch {
    return { status: "unavailable", score: null, model: null,
      durationMs: Math.round(performance.now() - started), inputTokens: null, outputTokens: null };
  }
}

export async function runCalibrationTrials(examples: readonly CalibrationExample[], trials: number,
  judge: (state: SyntheticJudgeState) => Promise<CalibrationJudgment>, signal?: AbortSignal) {
  const attempts: Attempt[] = [];
  // Limit concurrency and finish one trial before starting the next.
  for (let trial = 1; trial <= trials; trial++) {
    for (let index = 0; index < examples.length; index += 4) {
      signal?.throwIfAborted();
      attempts.push(...await Promise.all(examples.slice(index, index + 4).map(async ({ id, state }) =>
        ({ id, trial, ...await judge(state) }))));
    }
  }
  signal?.throwIfAborted();
  return attempts;
}

function measure(attempts: Attempt[], labels: Readonly<Record<string, TaskFitScore>>) {
  const scored = attempts.filter(({ status }) => status === "scored");
  const correct = scored.filter(({ id, score }) => score === labels[id]).length;
  const badHighScores = scored.filter(({ id, score }) => score === 3 && labels[id] === 1).length;
  const abstained = attempts.filter(({ status }) => status === "abstained").length;
  return { attempts: attempts.length, scored: scored.length, correct, abstained,
    unavailable: attempts.length - scored.length - abstained, badHighScores,
    coverage: attempts.length ? scored.length / attempts.length : null,
    agreement: scored.length ? correct / scored.length : null };
}

export function calibrationReport(examples: readonly CalibrationExample[], attempts: Attempt[], trials: number,
  labels: Readonly<Record<string, TaskFitScore>>) {
  const byId = Object.groupBy(attempts, ({ id }) => id);
  const complete = examples.filter(({ id }) => byId[id]?.length === trials && byId[id]?.every(({ status }) => status === "scored"));
  const repeatable = complete.filter(({ id }) => new Set(byId[id]?.map(({ score }) => score)).size === 1);
  const durations = attempts.map(({ durationMs }) => durationMs).sort((a, b) => a - b);
  const withUsage = attempts.filter(({ inputTokens, outputTokens }) => inputTokens !== null || outputTokens !== null);
  function percentile(fraction: number) {
    return durations[Math.ceil(durations.length * fraction) - 1] ?? null;
  }
  return {
    ...measure(attempts, labels),
    byKind: Object.fromEntries((["direct", "clarification", "boundary"] as const).map((kind) => {
      const ids = new Set(examples.filter((example) => example.kind === kind).map(({ id }) => id));
      return [kind, measure(attempts.filter(({ id }) => ids.has(id)), labels)];
    })),
    repeatability: trials > 1 ? { consistent: repeatable.length, fullyScored: complete.length, totalExamples: examples.length } : null,
    latencyMs: { p50: percentile(0.5), p95: percentile(0.95) },
    usage: { attemptsWithReportedUsage: withUsage.length,
      inputTokens: withUsage.reduce((sum, attempt) => sum + (attempt.inputTokens ?? 0), 0),
      outputTokens: withUsage.reduce((sum, attempt) => sum + (attempt.outputTokens ?? 0), 0) },
    models: [...new Set(attempts.flatMap(({ model }) => model ? [model] : []))],
    unresolvedScored: attempts.filter(({ status, model }) => status === "scored" && !model).length,
    observations: attempts.map(({ id, trial, score, status, durationMs }) => ({ id, trial, score, status, expected: labels[id], durationMs })),
  };
}
