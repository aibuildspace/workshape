import assert from "node:assert/strict";
import { test } from "node:test";
import { calibrationReport, reviewedCalibrationLabels, runCalibrationTrials, type CalibrationJudgment } from "../src/lib/ai-chat-calibration";
import { calibrationExamples, calibrationFingerprint } from "../src/lib/ai-chat-calibration-fixtures";
import { assessChatExample } from "../src/lib/ai-chat-example";
import { jevRubricVersion } from "../src/lib/ai-chat-judge";

process.env.WORKSHAPE_DB = ":memory:";

test("calibration splits keep different conversations and contain each anchored score", () => {
  const development = calibrationExamples("development");
  const holdout = calibrationExamples("holdout");
  assert.equal(development.length + holdout.length, 72);
  assert.equal(new Set([...development, ...holdout].map(({ id }) => id)).size, 72);
  const developmentPrompts = new Set(development.map(({ state }) => state.conversation.at(-1)?.content));
  assert(holdout.every(({ state }) => !developmentPrompts.has(state.conversation.at(-1)?.content)));
  for (const split of [development, holdout]) {
    for (const score of [1, 2, 3]) assert.equal(split.filter(({ seededScore }) => seededScore === score).length, 12);
  }
  assert.notEqual(calibrationFingerprint(development), calibrationFingerprint(holdout));
  assert.equal(calibrationFingerprint(holdout), calibrationFingerprint(calibrationExamples("holdout")));
});

test("reviewer labels must cover the exact version of the selected fixture split", () => {
  const examples = calibrationExamples("holdout");
  const datasetFingerprint = calibrationFingerprint(examples);
  const labels = Object.fromEntries(examples.map(({ id }) => [id, 2]));
  const review = { datasetFingerprint, rubricVersion: jevRubricVersion, labels };
  assert.deepEqual(reviewedCalibrationLabels(review, examples, datasetFingerprint), labels);
  assert.throws(() => reviewedCalibrationLabels({ ...review, datasetFingerprint: "stale" }, examples, datasetFingerprint), /fingerprint/);
  assert.throws(() => reviewedCalibrationLabels({ ...review, rubricVersion: "stale" }, examples, datasetFingerprint), /rubric version/);
  const partial = { ...labels };
  delete partial[examples[0].id];
  assert.throws(() => reviewedCalibrationLabels({ ...review, labels: partial }, examples, datasetFingerprint), /one score for each/);
  for (const invalidScore of [null, 4]) {
    const invalidLabels = { ...labels, [examples[0].id]: invalidScore };
    assert.throws(() => reviewedCalibrationLabels({ ...review, labels: invalidLabels }, examples, datasetFingerprint), /score from 1 to 3/);
  }
});

test("calibration keeps repeatability, agreement and coverage separate", async () => {
  const examples = calibrationExamples("holdout").slice(0, 2);
  const labels = { [examples[0].id]: 1, [examples[1].id]: 2 } as const;
  const scores: CalibrationJudgment[] = [
    { status: "scored", score: 3, model: "judge-fixture", durationMs: 15, inputTokens: 50, outputTokens: 2 },
    { status: "abstained", score: null, model: "judge-fixture", durationMs: 20, inputTokens: 50, outputTokens: 2 },
    { status: "scored", score: 3, model: "judge-fixture", durationMs: 30, inputTokens: 60, outputTokens: 3 },
    { status: "unavailable", score: null, model: null, durationMs: 100, inputTokens: null, outputTokens: null },
  ];
  let current = 0;
  const attempts = await runCalibrationTrials(examples, 2, async (state) => {
    assert(!Object.hasOwn(state, "seededScore"));
    assert.equal(state, examples[current % 2].state);
    return scores[current++];
  });
  const summary = calibrationReport(examples, attempts, 2, labels);
  assert.equal(summary.agreement, 0);
  assert.equal(summary.coverage, 0.5);
  assert.equal(summary.badHighScores, 2);
  assert.equal(summary.abstained, 1);
  assert.equal(summary.unavailable, 1);
  assert.deepEqual(summary.repeatability, { consistent: 1, fullyScored: 1, totalExamples: 2 });
  assert.deepEqual(summary.latencyMs, { p50: 20, p95: 100 });
  assert.deepEqual(summary.usage, { attemptsWithReportedUsage: 3, inputTokens: 160, outputTokens: 7 });
  assert(!JSON.stringify(summary).includes(examples[0].state.displayedReply.text));
});

test("only the function owner can send the fixed example and a Jev error preserves the sample reply", async (t) => {
  const owner = { id: "owner-fixture", role: "function_owner", name: "Fixture", email: "fixture@example.invalid", manager_id: null } as const;
  const previous = process.env.WORKSHAPE_JEV_API_KEY;
  process.env.WORKSHAPE_JEV_API_KEY = "fixture-only";
  t.after(() => {
    if (previous === undefined) delete process.env.WORKSHAPE_JEV_API_KEY;
    else process.env.WORKSHAPE_JEV_API_KEY = previous;
  });
  const judge = t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
    const state = JSON.parse(JSON.parse(String(init?.body)).state);
    assert.equal(state.conversation[0].content, "Which app should I use for a replacement monitor? I have not said where I use it.");
    assert(!JSON.stringify(state).includes(owner.email));
    return Response.json({ error: "Sample provider failure" }, { status: 503 });
  });
  await assert.rejects(assessChatExample({ ...owner, role: "employee" }, AbortSignal.timeout(1_000)), /function owner/);
  assert.equal(judge.mock.callCount(), 0);
  const result = await assessChatExample(owner, AbortSignal.timeout(1_000));
  assert.equal(judge.mock.callCount(), 1);
  assert.equal(result.status, "unavailable");
  assert.equal(result.reply, "Will you use the monitor at the office or at home?");
  assert.equal(result.score, null);
});
