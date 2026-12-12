import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { calibrationReviewMaterials } from "../src/lib/ai-chat-calibration";
import { appLinkHoldout } from "../src/lib/ai-chat-calibration-fixtures";
import { approvedJevReport, chatScoringPilot, saveJevPilot } from "../src/lib/ai-chat-scoring";
import { jevCalibrationById, latestJevCalibration, runJevHoldout } from "../src/lib/ai-jev-calibration";
import { db } from "../src/lib/db";

process.env.WORKSHAPE_DB = ":memory:";
const password = "Synthetic password only 123";
const { examples, rubric, split } = appLinkHoldout;
const { sheet, template } = calibrationReviewMaterials(split, examples, rubric);
function account(name: string, role: "employee" | "function_owner") {
  const email = `${name}@jev-calibration.example.invalid`;
  createAccount({ email, name, role, password });
  return accountByEmail(email)!;
}

test("the review sheet and empty template share IDs without supplying seeded scores", () => {
  assert.equal(sheet.examples.length, 6);
  assert.equal(sheet.datasetFingerprint, template.datasetFingerprint);
  assert.equal(sheet.rubricVersion, template.rubricVersion);
  assert.deepEqual(sheet.examples.map(({ id }) => id), Object.keys(template.labels));
  assert(Object.values(template.labels).every((value) => value === null));
  assert(sheet.examples.every((example) => !Object.hasOwn(example, "seededScore")));
});

test("a reviewed calibration is caller-scoped, stays outside the pilot until approved, and can be applied without re-upload", async (t) => {
  const owner = account("Owner", "function_owner");
  const otherOwner = account("OtherOwner", "function_owner");
  const employee = account("Member", "employee");
  const previousKey = process.env.WORKSHAPE_JEV_API_KEY;
  process.env.WORKSHAPE_JEV_API_KEY = "synthetic-holdout-key";
  t.after(() => {
    if (previousKey === undefined) delete process.env.WORKSHAPE_JEV_API_KEY;
    else process.env.WORKSHAPE_JEV_API_KEY = previousKey;
  });
  const labels = { ...template, labels: Object.fromEntries(examples.map(({ id, seededScore }) => [id, seededScore])) };
  const model = "jev-fixture-1";
  const states = new Map(examples.map(({ state, seededScore }) => [JSON.stringify(state), seededScore]));
  let judgeEntered!: () => void;
  let releaseJudge!: () => void;
  const waiting = new Promise<void>((resolve) => { judgeEntered = resolve; });
  const hold = new Promise<void>((resolve) => { releaseJudge = resolve; });
  const judge = t.mock.method(globalThis, "fetch", async (_url: string, request?: RequestInit) => {
    const sent = JSON.parse(String(request?.body));
    assert.equal(sent.model, model);
    assert.deepEqual(sent.questions.task_fit.criteria, rubric.criteria);
    assert(!Object.hasOwn(sent, "labels"));
    const score = states.get(sent.state);
    assert.ok(score);
    judgeEntered();
    await hold;
    const index = score - 1;
    return Response.json({ model, answers: {
      task_fit: { type: "score", score: index, probabilities: { "0": Number(index === 0), "1": Number(index === 1), "2": Number(index === 2) } },
      reason: { type: "choice", choice: score === 3 ? "none" : "wrong_intent" },
    } });
  });
  const input = { model, trials: 1, labels };
  const signal = new AbortController().signal;
  await assert.rejects(runJevHoldout(employee, input, signal), /unavailable/);
  await assert.rejects(runJevHoldout(owner, { ...input, labels: template }, signal), /score from 1 to 3/);
  await assert.rejects(runJevHoldout(owner, { ...input, labels: { ...labels, rubricVersion: "task-fit-v2" } }, signal), /rubric version/);
  assert.equal(judge.mock.callCount(), 0);
  const running = runJevHoldout(owner, input, signal);
  await waiting;
  try { await assert.rejects(runJevHoldout(owner, input, signal), /already in progress/); }
  finally { releaseJudge(); }
  const { id } = await running;
  assert.equal(judge.mock.callCount(), examples.length);
  const latest = latestJevCalibration(owner)!;
  assert.equal(latest.id, id);
  assert.equal(latest.report.judges.jev.correct, examples.length);
  assert(approvedJevReport(latest.report, model));
  assert.equal(jevCalibrationById(otherOwner, id), null);
  assert.throws(() => jevCalibrationById(employee, id), /unavailable/);
  assert.equal(await chatScoringPilot(), null);
  assert(!JSON.stringify(latest.report).includes(examples[0].state.displayedReply.text));
  await assert.rejects(saveJevPilot(otherOwner, { model, enabled: true, revision: 0, calibrationRunId: id }), /not found/);
  await saveJevPilot(owner, { model, enabled: true, revision: 0, calibrationRunId: id });
  assert.equal(await chatScoringPilot(), model);
});

test("a cancelled holdout stops between batches and releases the run claim", async (t) => {
  const actor = account("CancelOwner", "function_owner");
  const previousKey = process.env.WORKSHAPE_JEV_API_KEY;
  process.env.WORKSHAPE_JEV_API_KEY = "synthetic-holdout-key";
  t.after(() => {
    if (previousKey === undefined) delete process.env.WORKSHAPE_JEV_API_KEY;
    else process.env.WORKSHAPE_JEV_API_KEY = previousKey;
  });
  const labels = { ...template, labels: Object.fromEntries(examples.map(({ id, seededScore }) => [id, seededScore])) };
  const input = { model: "jev-fixture-1", trials: 3, labels };
  const controller = new AbortController();
  const judge = t.mock.method(globalThis, "fetch", async () => {
    controller.abort();
    return Response.json({ error: "Fixture interrupted" }, { status: 503 });
  });
  await assert.rejects(runJevHoldout(actor, input, controller.signal), /Calibration stopped/);
  assert(judge.mock.callCount() <= 4);
  assert.equal(latestJevCalibration(actor), null);
  assert.equal((db().prepare("SELECT status FROM ai_jev_calibration_runs WHERE actor_id = ?").get(actor.id) as { status: string }).status, "stopped");
  await runJevHoldout(actor, { ...input, trials: 1 }, new AbortController().signal);
  assert.equal(latestJevCalibration(actor)?.report.judges.jev.unavailable, examples.length);
});
