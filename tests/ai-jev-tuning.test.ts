import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { assessChatExample } from "../src/lib/ai-chat-example";
import { calibrationExamples } from "../src/lib/ai-chat-calibration-fixtures";
import { activeJevTuning, jevTuningMaterials, jevTuningRunReport, jevTuningSettings, listJevTuningRuns, selectJevTuning,
  trainJevTuning } from "../src/lib/ai-jev-tuning";
import { chatScoringPilot } from "../src/lib/ai-chat-scoring";
import { db } from "../src/lib/db";

process.env.WORKSHAPE_DB = ":memory:";
const model = "jev-synthetic-version";
const lookup = new Map([...calibrationExamples("development"), ...calibrationExamples("holdout")].map((example) =>
  [JSON.stringify(example.state), example]));

function account(name: string, role: "function_owner" | "employee" = "function_owner") {
  const email = `${name}@tuning.example.invalid`;
  createAccount({ email, name, role, password: "Synthetic password only 029" });
  return accountByEmail(email)!;
}

function labels(split: "development" | "holdout") {
  const { sheet, template } = jevTuningMaterials[split];
  const expected = new Map(calibrationExamples(split).map(({ id, seededScore }) => [id, seededScore]));
  return { ...template, labels: Object.fromEntries(sheet.examples.map(({ id }) => [id, expected.get(id)])) };
}

const input = { model: "jev-latest", developmentLabels: labels("development"), holdoutLabels: labels("holdout") };

function judgment(score: number, confidence: number, version = model) {
  const other = (1 - confidence) / 2;
  const index = score - 1;
  return Response.json({ model: version, answers: {
    task_fit: { type: "score", score: index, probabilities: Object.fromEntries([0, 1, 2].map((i) => [i, i === index ? confidence : other])) },
    reason: { type: "choice", choice: score === 3 ? "none" : "missing_detail" },
  } });
}

test("Jev training learns from development labels and requires private, explicit activation after holdout improvement", async (t) => {
  const owner = account("tuner");
  const other = account("other");
  const employee = account("member", "employee");
  const key = process.env.WORKSHAPE_JEV_API_KEY;
  process.env.WORKSHAPE_JEV_API_KEY = "synthetic-tuning-key";
  t.after(() => { if (key === undefined) delete process.env.WORKSHAPE_JEV_API_KEY; else process.env.WORKSHAPE_JEV_API_KEY = key; });
  let serving = false;
  let changedModel = false;
  const judge = t.mock.method(globalThis, "fetch", async (url: string, request?: RequestInit) => {
    assert.equal(url, "https://api.typesafe.ai/v1/systemone");
    const body = JSON.parse(String(request?.body));
    assert.equal(body.model, serving ? model : input.model);
    assert.deepEqual(Object.keys(body).sort(), ["model", "questions", "state"]);
    const example = lookup.get(body.state);
    assert.ok(example);
    assert.equal(example.id.startsWith("monitor-location-"), serving);
    return judgment(example.seededScore, 0.64, changedModel ? "jev-other-version" : model);
  });
  const signal = AbortSignal.timeout(5_000);
  await assert.rejects(trainJevTuning(employee, input, signal), /unavailable/);
  await assert.rejects(trainJevTuning(owner, { ...input, developmentLabels: input.holdoutLabels }, signal), /Development labels/);
  assert.equal(judge.mock.callCount(), 0);
  const { id } = await trainJevTuning(owner, input, signal);
  const latest = jevTuningSettings(owner).history.runs[0];
  assert.equal(judge.mock.callCount(), 69);
  assert.equal(latest.decision, "eligible");
  assert.deepEqual(latest.base, { attempts: 36, scored: 0, correct: 0, badHighScores: 0 });
  assert.deepEqual(latest.tuned, { attempts: 36, scored: 36, correct: 36, badHighScores: 0 });
  assert.deepEqual(latest.changes, { improved: 36, regressed: 0 });
  assert.deepEqual(jevTuningSettings(other).history.runs, []);
  assert.equal(activeJevTuning(owner), null);
  assert.throws(() => selectJevTuning(employee, { runId: id, revision: 0 }), /unavailable/);
  assert.throws(() => selectJevTuning(other, { runId: id, revision: 0 }), /unavailable/);
  const report = jevTuningRunReport(owner, id)!;
  assert.equal(report.holdoutScores?.length, 36);
  assert.deepEqual(report.holdoutScores?.map(({ id, expected, available, base, tuned }) => [id, expected, available, base, tuned]),
    calibrationExamples("holdout").map(({ id, seededScore }) => [id, seededScore, true, null, seededScore]));
  assert(!JSON.stringify(report).includes("displayedReply"));
  assert(!JSON.stringify(report).includes("probabilities"));
  assert.equal(jevTuningRunReport(other, id), null);
  assert.throws(() => jevTuningRunReport(employee, id), /unavailable/);

  assert.deepEqual(selectJevTuning(owner, { runId: id, revision: 0 }), { revision: 1 });
  assert.throws(() => selectJevTuning(owner, { runId: null, revision: 0 }), /changed/);
  assert.equal(await chatScoringPilot(), null);
  serving = true;
  const example = await assessChatExample(owner, signal);
  assert.equal(example.score, 3);
  assert.equal(example.calibrated, true);
  changedModel = true;
  assert.equal((await assessChatExample(owner, signal)).status, "unavailable");
  selectJevTuning(owner, { runId: null, revision: 1 });
  assert.equal(activeJevTuning(owner), null);
});

test("a severe holdout error or an unavailable provider cannot activate a tuning candidate", async (t) => {
  const owner = account("failure");
  const previous = process.env.WORKSHAPE_JEV_API_KEY;
  process.env.WORKSHAPE_JEV_API_KEY = "synthetic-tuning-key";
  t.after(() => { if (previous === undefined) delete process.env.WORKSHAPE_JEV_API_KEY; else process.env.WORKSHAPE_JEV_API_KEY = previous; });
  const flipped = calibrationExamples("holdout").find(({ seededScore }) => seededScore === 1)!.id;
  let outage = false;
  t.mock.method(globalThis, "fetch", async (_url: string, request?: RequestInit) => {
    if (outage) return new Response(null, { status: 503 });
    const { state } = JSON.parse(String(request?.body));
    const example = lookup.get(state)!;
    return example.id === flipped ? judgment(3, 0.99) : judgment(example.seededScore, 0.64);
  });
  const signal = AbortSignal.timeout(5_000);
  const { id } = await trainJevTuning(owner, input, signal);
  const failed = jevTuningSettings(owner).history.runs[0];
  assert.equal(failed.decision, "holdout_failed");
  assert.equal(failed.tuned?.badHighScores, 1);
  assert.throws(() => selectJevTuning(owner, { runId: id, revision: 0 }), /did not pass/);
  outage = true;
  await trainJevTuning(owner, input, signal);
  assert.equal(jevTuningSettings(owner).history.runs[0].decision, "insufficient_data");
  assert.equal(activeJevTuning(owner), null);
});

test("tuning history pages remain stable and an older passing run can be restored", () => {
  const owner = account("history");
  const other = account("history-other");
  const employee = account("history-member", "employee");
  const startedAt = "2026-12-11T01:00:00.000Z";
  const insert = db().prepare(`INSERT INTO ai_jev_tuning_runs (id, actor_id, status, started_at, report)
    VALUES (?, ?, ?, ?, ?)`);
  // A stored version from before tuning runs recorded the individual holdout scores.
  const legacy = {
    version: "ordinal-calibration-v1", rubric: jevTuningMaterials.development.template.rubricVersion,
    developmentFingerprint: jevTuningMaterials.development.template.datasetFingerprint,
    holdoutFingerprint: jevTuningMaterials.holdout.template.datasetFingerprint, requestedModel: "jev-latest", model,
    developmentAvailable: 33, developmentTotal: 33, decision: "eligible",
    base: { attempts: 36, scored: 25, correct: 20, badHighScores: 1 },
    tuned: { attempts: 36, scored: 29, correct: 25, badHighScores: 0 },
    profile: { temperature: 0.8, offsets: [0, 0, 0.5] },
  };
  function record(actorId: string, report: unknown, status = "completed") {
    const id = randomUUID();
    insert.run(id, actorId, status, startedAt, JSON.stringify(report));
    return id;
  }
  const earlierPassing = record(owner.id, legacy);
  const rejected = { ...legacy, decision: "holdout_failed" };
  const rejectedRuns = Array.from({ length: 5 }, () => record(owner.id, rejected));
  const otherPassing = record(other.id, legacy);
  record(owner.id, legacy, "stopped");

  const first = listJevTuningRuns(owner);
  assert.deepEqual(first.runs.map(({ id }) => id), [...rejectedRuns].reverse());
  assert(first.nextBefore);
  assert.throws(() => listJevTuningRuns(employee), /unavailable/);
  assert.throws(() => listJevTuningRuns(owner, otherPassing), /not found/);
  assert.throws(() => listJevTuningRuns(owner, "not-an-id"), /valid tuning/);
  assert.deepEqual(listJevTuningRuns(other).runs.map(({ id }) => id), [otherPassing]);

  record(owner.id, rejected);
  const second = listJevTuningRuns(owner, first.nextBefore);
  assert.deepEqual(second.runs.map(({ id, changes }) => ({ id, changes })), [{ id: earlierPassing, changes: null }]);
  assert.equal(second.nextBefore, null);
  assert.equal(jevTuningRunReport(owner, earlierPassing)?.holdoutScores, undefined);
  selectJevTuning(owner, { runId: earlierPassing, revision: 0 });
  assert.equal(jevTuningSettings(owner).active?.id, earlierPassing);
  assert.throws(() => selectJevTuning(owner, { runId: rejectedRuns[0], revision: 1 }), /did not pass/);
  assert.equal(activeJevTuning(owner)?.id, earlierPassing);
});
