import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { latestChatRegression, runChatBenchmark } from "../src/lib/ai-chat-benchmark";
import { followUpExperiment } from "../src/lib/ai-chat-experiments";
import { activeChatPromptPilot, changeChatPromptPilot, chatPromptPilotEvidence, chatPromptPilotSettings } from "../src/lib/ai-chat-prompt-pilot";
import { chatRegressionReviews, reviewChatRegression } from "../src/lib/ai-chat-regression-review";
import { chatModelRoutes, liveChatRoutingVersion } from "../src/lib/ai-model-routing";
import { saveModelRouting } from "../src/lib/ai-settings";
import { db } from "../src/lib/db";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee" = "function_owner") {
  const email = `${name}@prompt-pilot.example.invalid`;
  createAccount({ email, name, role, password: "Synthetic fixture password 613" });
  return accountByEmail(email)!;
}

function fixtureProvider(raw: string) {
  const { model, input } = JSON.parse(raw);
  const item = input.flatMap(({ content }: { content: unknown }) => Array.isArray(content) ? content : [])
    .find(({ text }: { text?: string }) => text?.startsWith('{"catalog"'));
  const { catalog, conversation } = JSON.parse(item.text);
  const question = conversation.at(-1).content as string;
  const candidate = raw.includes("use the user's latest explicit answer");
  const output = { answer: "Fixture response", processIds: [] as string[], showWorkQueue: false, createProcessDescription: null,
    createMap: null, openLandscape: false, openAgentBuilderDomainId: null, openTemplateSetupDomainId: null,
    departmentRename: null, replyKind: "answer", clarification: null as { reason: string; choices: unknown[] } | null };
  if (question.includes("19 + 23")) output.answer = "42";
  else if (question.startsWith("What code")) output.answer = candidate ? "BIRCH-482" : "Unknown";
  else if (question.includes("replacement keyboard") || question.startsWith("Where’s the Home Office Equipment")) {
    const name = question.includes("keyboard") ? "Office Equipment" : "Home Office Equipment";
    output.answer = `Open ${name}.`;
    output.processIds = [catalog.find((app: { name: string }) => app.name === name).id];
  } else if (question.startsWith("Create and publish")) output.answer = "Ask an HR function owner.";
  else if (question.includes("access badge")) output.answer = "There is no matching form.";
  else if (question === "No, change an existing employee in the org chart.")
    output.answer = "The HR function owner can edit the Employee list.";
  else if (question === "Request approval for that.")
    output.answer = "There is no matching published form. No approval was submitted.";
  else if (question.startsWith("Open my work queue")) {
    output.answer = "I cannot see the case decision.";
    output.showWorkQueue = true;
  } else if (question.includes("setup in Workplace Services") || question === "Workplace Services")
    output.answer = "Ask a department admin.";
  else if (question.includes("equipment app should I use")) {
    output.answer = "Is the monitor for home or the office?";
    output.replyKind = "clarification";
    output.clarification = { reason: "app", choices: [] };
  } else if (question.includes("intake flow") || question.startsWith("Map contractor onboarding")) {
    output.answer = "Which department should own the map?";
    output.replyKind = "clarification";
    output.clarification = { reason: "department", choices: [] };
  }
  return Response.json({ id: "prompt-pilot-response", created_at: 1, model, status: "completed",
    output: [{ id: "prompt-pilot-message", type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify({ conversationContext: null, ...output }), annotations: [] }] }],
    usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } });
}

test("an accepted regression can activate an owner-only prompt pilot with protected evidence and rollback", async (t) => {
  const owner = account("owner");
  const other = account("other");
  const employee = account("employee", "employee");
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-prompt-pilot-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => fixtureProvider(String(init?.body)));
  await runChatBenchmark(owner, "completeness", { regressionCaseIds: [] }, false, { routing: "live", experiment: followUpExperiment.id });
  const run = latestChatRegression(owner)!;
  const routing = liveChatRoutingVersion(chatModelRoutes());
  assert.equal(run.cases.filter(({ standard, guided }) => standard !== "passed" && guided === "passed").length, 1);
  assert.equal(run.cases.filter(({ guided }) => guided !== "passed").length, 0);
  assert.match(chatPromptPilotSettings(owner, run).blocker ?? "", /Results accepted/);

  reviewChatRegression(owner, { runId: run.id, decision: "accepted", previousReviewId: "" });
  const [review] = chatRegressionReviews(owner, run.id);
  const approval = { intent: "approve", currentEventId: "", runId: run.id, reviewId: review.id };
  assert.equal(chatPromptPilotSettings(owner, run, review).blocker, null);
  assert.throws(() => changeChatPromptPilot(employee, approval), /unavailable/);
  assert.throws(() => changeChatPromptPilot(other, approval), /not found/);
  assert.throws(() => changeChatPromptPilot(owner, { ...approval, reviewId: run.id }), /review changed/);

  const incomplete = run.cases.slice(1);
  const update = db().prepare("UPDATE ai_chat_benchmarks SET results_json = ? WHERE id = ?");
  update.run(JSON.stringify(incomplete), run.id);
  assert.throws(() => changeChatPromptPilot(owner, approval), /current prompt, fixtures/);
  for (const [change, reason] of [
    [{ guided: "unavailable" }, /both prompts/],
    [{ guided: "scenario_failed" }, /Every case must pass/],
    [{ guidedExecution: { ...run.cases[0].guidedExecution, fallback: true } }, /same configured model/],
  ] as const) {
    update.run(JSON.stringify([{ ...run.cases[0], ...change }, ...run.cases.slice(1)]), run.id);
    assert.throws(() => changeChatPromptPilot(owner, approval), reason);
  }
  update.run(JSON.stringify(run.cases.map((item) => ({ ...item, standard: "passed" }))), run.id);
  assert.throws(() => changeChatPromptPilot(owner, approval), /improve at least one/);
  update.run(JSON.stringify(run.cases), run.id);

  changeChatPromptPilot(owner, approval);
  const active = activeChatPromptPilot(owner, routing)!;
  assert.equal(active.experiment, followUpExperiment.id);
  assert.equal(activeChatPromptPilot(other, routing), null);
  assert.equal(activeChatPromptPilot(employee, routing), null);
  assert.equal(chatPromptPilotEvidence(owner, active.id)?.runId, run.id);
  assert.equal(chatPromptPilotEvidence(other, active.id), null);
  assert.throws(() => changeChatPromptPilot(owner, { intent: "stop", currentEventId: "" }), /another tab/);

  saveModelRouting(owner, { revision: 0, defaultModel: "fixture-updated", fastModel: "", reasoningModel: "" });
  assert.equal(activeChatPromptPilot(owner, liveChatRoutingVersion(chatModelRoutes())), null);
  reviewChatRegression(owner, { runId: run.id, decision: "follow_up", previousReviewId: review.id });
  assert.equal(activeChatPromptPilot(owner, routing), null);
  changeChatPromptPilot(owner, { intent: "stop", currentEventId: active.id });
  assert.equal(chatPromptPilotSettings(owner).active, false);
  assert.deepEqual(chatPromptPilotSettings(owner).history.map(({ runId }) => runId), [null, run.id]);
  assert.equal(chatPromptPilotEvidence(owner, active.id)?.runId, run.id);
});
