import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { appLinkHoldout, calibrationExamples, calibrationFingerprint } from "../src/lib/ai-chat-calibration-fixtures";
import { jevRubricVersion, assessSyntheticReply } from "../src/lib/ai-chat-judge";
import { chatScoringPilot, jevPilotSettings, saveJevPilot } from "../src/lib/ai-chat-scoring";
import { aiModelRoute } from "../src/lib/ai-model-routing";
import { aiProviderStatus, getAiApiKey, saveAiApiKey } from "../src/lib/ai-provider";
import { saveModelRouting, savedJevPilot } from "../src/lib/ai-settings";
import { db } from "../src/lib/db";

process.env.WORKSHAPE_DB = ":memory:";
const password = "Synthetic password only 123";
const ownerEmail = "owner@ai-settings.example.invalid";
const employeeEmail = "employee@ai-settings.example.invalid";
createAccount({ email: ownerEmail, name: "Owner", role: "function_owner", password });
createAccount({ email: employeeEmail, name: "Employee", role: "employee", password });
const owner = accountByEmail(ownerEmail)!;
const employee = accountByEmail(employeeEmail)!;

test("saved routing overrides individual tiers and rejects unauthorized or stale edits", () => {
  const previous = { OPENAI_MODEL: process.env.OPENAI_MODEL, OPENAI_FAST_MODEL: process.env.OPENAI_FAST_MODEL,
    OPENAI_REASONING_MODEL: process.env.OPENAI_REASONING_MODEL };
  Object.assign(process.env, { OPENAI_MODEL: "env-default", OPENAI_FAST_MODEL: "env-fast", OPENAI_REASONING_MODEL: "env-reasoning" });
  try {
    assert.equal(aiModelRoute("fast").model, "env-fast");
    const input = { defaultModel: "saved-default", fastModel: "", reasoningModel: "saved-reasoning", revision: 0 };
    assert.throws(() => saveModelRouting(employee, input), /unavailable/);
    assert.throws(() => saveModelRouting(owner, { ...input, fastModel: "invalid model!" }), /model IDs/);
    assert.deepEqual(saveModelRouting(owner, input), { revision: 1 });
    assert.deepEqual(aiModelRoute("fast"), { model: "env-fast", fallback: "saved-default" });
    assert.equal(aiModelRoute("reasoning").model, "saved-reasoning");
    assert.throws(() => saveModelRouting(owner, { ...input, defaultModel: "stale-default" }), /changed/);
    assert.equal(aiModelRoute("default").model, "saved-default");
    saveModelRouting(owner, { defaultModel: "", fastModel: "", reasoningModel: "", revision: 1 });
    assert.deepEqual(aiModelRoute("reasoning"), { model: "env-reasoning", fallback: "env-default" });
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("the Jev pilot requires an authorized, current report and respects pause", async (t) => {
  const model = "jev-fixture-1";
  const { examples, datasetFingerprint, rubric } = appLinkHoldout;
  const report = { split: "holdout", datasetFingerprint, reference: "reviewed labels supplied by operator",
    rubric: rubric.version, examples: examples.length, trials: 1, judges: { jev: {
      attempts: examples.length, scored: examples.length, correct: examples.length, badHighScores: 0, unresolvedScored: 0, models: [model],
      observations: [{ content: "private-looking synthetic marker to discard at import" }],
    } } };
  const directory = mkdtempSync(join(tmpdir(), "workshape-jev-settings-"));
  const previous = Object.fromEntries(["WORKSHAPE_JEV_API_KEY", "WORKSHAPE_JEV_MODEL", "WORKSHAPE_JEV_PILOT_REPORT", "WORKSHAPE_CREDENTIAL_KEY"]
    .map((key) => [key, process.env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(directory, { recursive: true, force: true });
  });
  delete process.env.WORKSHAPE_JEV_API_KEY;
  delete process.env.WORKSHAPE_JEV_MODEL;
  delete process.env.WORKSHAPE_JEV_PILOT_REPORT;
  process.env.WORKSHAPE_CREDENTIAL_KEY = randomBytes(32).toString("base64");
  const jevKey = "synthetic-jev-key-stored-001";
  const openAiKey = "synthetic-openai-key-stored-002";

  const initial = { model, enabled: true, report, revision: 0 };
  await assert.rejects(saveJevPilot(employee, initial), /unavailable/);
  await assert.rejects(jevPilotSettings(employee), /unavailable/);
  await assert.rejects(saveJevPilot(owner, initial), /working Jev API key/);
  assert.throws(() => saveAiApiKey(employee, jevKey, "jev"), /unavailable/);
  saveAiApiKey(owner, openAiKey);
  saveAiApiKey(owner, jevKey, "jev");
  assert.equal(getAiApiKey("jev"), jevKey);
  assert.equal(getAiApiKey(), openAiKey);
  assert.equal(aiProviderStatus(owner, "jev").keyHint, "-001");
  const settingsRows = JSON.stringify(db().prepare("SELECT * FROM ai_provider_settings").all());
  assert(!settingsRows.includes(jevKey) && !settingsRows.includes(openAiKey));

  await assert.rejects(saveJevPilot(owner, { ...initial, model: "jev-other" }), /exact Jev model/);
  await assert.rejects(saveJevPilot(owner, { ...initial, report: { ...report, reference: "seeded fixture labels" } }), /reviewed holdout/);
  assert.equal(savedJevPilot(), undefined);
  const fixtures = calibrationExamples("holdout");
  const earlierReport = { ...report, rubric: jevRubricVersion, examples: fixtures.length, datasetFingerprint: calibrationFingerprint(fixtures),
    judges: { jev: { ...report.judges.jev, attempts: fixtures.length, scored: 33, correct: 30 } } };
  const reportFile = join(directory, "report.json");
  writeFileSync(reportFile, JSON.stringify(earlierReport));
  process.env.WORKSHAPE_JEV_MODEL = model;
  process.env.WORKSHAPE_JEV_PILOT_REPORT = reportFile;
  assert.equal(await chatScoringPilot(), null);
  await assert.rejects(saveJevPilot(owner, { ...initial, report: earlierReport }), /current app-link rubric/);
  assert.deepEqual(await saveJevPilot(owner, initial), { revision: 1 });
  assert.equal(await chatScoringPilot(), model);
  assert.equal((await jevPilotSettings(owner)).source, "saved");
  assert(!savedJevPilot()?.report?.includes("private-looking synthetic marker"));

  const provider = t.mock.method(globalThis, "fetch", async (_url: string, request?: RequestInit) => {
    assert.equal(new Headers(request?.headers).get("Authorization"), `Bearer ${jevKey}`);
    assert.equal(JSON.parse(String(request?.body)).model, model);
    return Response.json({ model, answers: {
      task_fit: { type: "score", score: 2, probabilities: { "0": 0.01, "1": 0.04, "2": 0.95 } },
      reason: { type: "choice", choice: "none" },
    } });
  });
  const result = await assessSyntheticReply(fixtures[0].state, AbortSignal.timeout(500));
  assert.equal(result.status, "scored");
  assert.equal(provider.mock.callCount(), 1);

  await assert.rejects(saveJevPilot(owner, { model, enabled: false, revision: 0 }), /changed/);
  await assert.rejects(saveJevPilot(owner, { model: "jev-other", enabled: true, revision: 1 }), /selected Jev model/);
  assert.equal(await chatScoringPilot(), model);
  writeFileSync(reportFile, JSON.stringify(report));
  await saveJevPilot(owner, { model, enabled: false, revision: 1 });
  assert.equal(await chatScoringPilot(), null);
  await saveJevPilot(owner, { model, enabled: true, revision: 2 });
  assert.equal(await chatScoringPilot(), model);
});

test("upgrading a legacy database preserves the saved OpenAI key and audit event", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "workshape-provider-migration-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const env = { ...process.env, WORKSHAPE_DB: join(directory, "legacy.sqlite"),
    WORKSHAPE_CREDENTIAL_KEY: randomBytes(32).toString("base64") };
  function run(code: string) {
    execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { env });
  }
  const imports = `
    import assert from "node:assert/strict";
    import { accountByEmail, createAccount } from "./src/lib/accounts.ts";
    import { db } from "./src/lib/db.ts";
    import { getAiApiKey, saveAiApiKey } from "./src/lib/ai-provider.ts";
    const email = "owner@migration.example.invalid";
    const original = "synthetic-legacy-openai-key-001";
  `;
  run(imports + `
    createAccount({ email, name: "Owner", role: "function_owner", password: "Synthetic password only 123" });
    saveAiApiKey(accountByEmail(email), original);
    db().exec(\`ALTER TABLE ai_provider_settings RENAME TO current_settings;
      CREATE TABLE ai_provider_settings (
        provider TEXT PRIMARY KEY CHECK (provider = 'openai'), encrypted_key TEXT NOT NULL, key_hint TEXT NOT NULL,
        updated_by TEXT NOT NULL REFERENCES users(id), updated_at TEXT NOT NULL);
      INSERT INTO ai_provider_settings SELECT * FROM current_settings;
      DROP TABLE current_settings;
      ALTER TABLE ai_provider_events RENAME TO current_events;
      CREATE TABLE ai_provider_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL CHECK (provider = 'openai'),
        actor_id TEXT NOT NULL REFERENCES users(id), action TEXT NOT NULL CHECK (action IN ('saved', 'replaced')), created_at TEXT NOT NULL);
      INSERT INTO ai_provider_events SELECT * FROM current_events;
      DROP TABLE current_events;\`);
  `);
  run(imports + `
    assert.equal(getAiApiKey(), original);
    saveAiApiKey(accountByEmail(email), "synthetic-jev-after-migration", "jev");
    assert.equal(getAiApiKey(), original);
    assert.equal(getAiApiKey("jev"), "synthetic-jev-after-migration");
    assert.deepEqual(db().prepare("SELECT provider FROM ai_provider_events ORDER BY id").all().map(row => row.provider), ["openai", "jev"]);
  `);
});
