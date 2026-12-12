import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { calibrationReport, calibrationReviewMaterials, openAiSyntheticAssessment, reviewedCalibrationLabels, runCalibrationTrials } from "../src/lib/ai-chat-calibration";
import { appLinkHoldout, calibrationExamples, calibrationFingerprint } from "../src/lib/ai-chat-calibration-fixtures";
import { assessReply, chatJudgeAvailable, taskFitJudgeRubric } from "../src/lib/ai-chat-judge";
import { approvedJevReport } from "../src/lib/ai-chat-scoring";
import { aiModel, aiProviderAvailable } from "../src/lib/ai-provider";
import { jevModel } from "../src/lib/ai-settings";

async function main() {
  const { values } = parseArgs({ options: {
    split: { type: "string", default: "holdout" },
    scope: { type: "string", default: "task-fit" },
    judge: { type: "string", default: "both" },
    trials: { type: "string", default: "1" },
    labels: { type: "string" },
    "review-sheet": { type: "boolean" },
  } });
  const { split, scope, judge, labels: labelsFile } = values;
  if (split !== "development" && split !== "holdout") throw new Error("Choose development or holdout for --split.");
  if (scope !== "task-fit" && scope !== "app-links") throw new Error("Choose task-fit or app-links for --scope.");
  if (scope === "app-links" && split !== "holdout") throw new Error("App-link calibration uses the holdout split.");
  if (judge !== "both" && judge !== "openai" && judge !== "jev") throw new Error("Choose openai, jev, or both for --judge.");
  if (!/^[1-3]$/.test(values.trials)) throw new Error("Choose one to three trials.");
  const trials = Number(values.trials);
  const examples = scope === "app-links" ? appLinkHoldout.examples : calibrationExamples(split);
  const datasetFingerprint = calibrationFingerprint(examples);
  const rubric = scope === "app-links" ? appLinkHoldout.rubric : taskFitJudgeRubric;
  if (values["review-sheet"]) {
    console.log(JSON.stringify(calibrationReviewMaterials(split, examples, rubric).sheet, null, 2));
    return;
  }
  const labels = labelsFile ? reviewedCalibrationLabels(await readLabelFile(labelsFile), examples, datasetFingerprint, rubric.version) :
    Object.fromEntries(examples.map(({ id, seededScore }) => [id, seededScore]));
  const reference = labelsFile ? "reviewed labels supplied by operator" : "seeded fixture labels";
  const metadata = { split, datasetFingerprint, reference, rubric: rubric.version, examples: examples.length, trials };
  const judges: Record<string, unknown> = {};
  const summarize = (attempts: Awaited<ReturnType<typeof runCalibrationTrials>>) => calibrationReport(examples, attempts, trials, labels);

  let ran = false;
  if (judge !== "jev") {
    if (aiProviderAvailable()) {
      ran = true;
      const model = aiModel();
      judges.openai = summarize(await runCalibrationTrials(examples, trials, (state) => openAiSyntheticAssessment(model, state, rubric)));
    } else {
      judges.openai = { status: "not_configured" };
    }
  }
  if (judge !== "openai") {
    if (chatJudgeAvailable()) {
      ran = true;
      const model = jevModel() || "jev-latest";
      const jev = summarize(await runCalibrationTrials(examples, trials, async (state) => {
        const result = await assessReply(state, AbortSignal.timeout(3_000), model, rubric);
        return result.status === "unavailable"
          ? { ...result, score: null, model: null, inputTokens: null, outputTokens: null }
          : result;
      }));
      judges.jev = { ...jev, meetsProposedPilotTargets: labelsFile && scope === "app-links"
        ? jev.models.length === 1 && approvedJevReport({ ...metadata, judges: { jev } }, jev.models[0]) : null };
    } else {
      judges.jev = { status: "not_configured" };
    }
  }
  console.log(JSON.stringify({ ...metadata, judges }, null, 2));
  if (!ran) process.exitCode = 1;
}

async function readLabelFile(path: string): Promise<unknown> {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch { throw new Error("Could not read the review labels as JSON."); }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Calibration failed.");
  process.exitCode = 1;
});
