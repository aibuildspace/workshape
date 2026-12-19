import assert from "node:assert/strict";
import { test } from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { generateChatReply, resolveChatReply, type ChatMessage } from "../src/lib/ai-chat";
import { guidanceForBenchmarkFailures, latestChatBenchmark, runChatBenchmark } from "../src/lib/ai-chat-benchmark";
import { assessSyntheticReply } from "../src/lib/ai-chat-judge";
import { aiModel } from "../src/lib/ai-provider";

process.env.WORKSHAPE_DB = ":memory:";

const people = { id: "2a3242db-69a7-4e21-8dae-072c74c05d2a", name: "People Operations" };
const workplace = { id: "16a40dbf-d60a-4e21-8dae-072c74c05d2a", name: "Workplace Services" };
const equipment = { id: "b57aa3fd-9c30-4ecc-b94c-39ce8df69ec1", name: "Office Equipment", purpose: "Request office supplies" };
const homeEquipment = { id: "291777c8-7921-4501-886a-88e30323523e", name: "Home Office Equipment", purpose: "Request equipment for home" };
const workspace = { apps: [equipment], departments: [people, workplace], manageableDepartments: [people] };
const reply = {
  answer: "Which department should own the draft?", processIds: [], showWorkQueue: false, openLandscape: false,
  createProcessDescription: null, createMap: null, departmentRename: null, openAgentBuilderDomainId: null,
  openTemplateSetupDomainId: null,
} as const;
const base = { ...reply, processIds: [] as string[] };

test("employee change follow-ups use the current catalog and keep approval separate from editing", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-employee-change-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const approval = { id: "f07c01da-e43e-4d67-bf88-7dfd607d5402", name: "Reporting line change", purpose: "Request approval to change an employee's reporting line" };
  const messages: ChatMessage[] = [
    { role: "user", content: "No, change an existing employee in the org chart." },
    { role: "assistant", content: "The HR function owner can edit the Employee list." },
    { role: "user", content: "Request approval for that." },
  ];
  let requestBody = "";
  const provider = t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    requestBody = String(request.body);
    const output = { ...base, answer: "Open Reporting line change to request approval.", processIds: [approval.id],
      replyKind: "answer", clarification: null };
    return Response.json({ id: "employee_change_response", created_at: 1, model: "synthetic-employee-model", status: "completed",
      output: [{ id: "employee_change_message", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ conversationContext: null, ...output }), annotations: [] }] }],
      usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } });
  });
  const input = { model: aiModel("synthetic-employee-model"), role: "employee", messages,
    workspace: { ...workspace, apps: [approval] }, guidance: null, signal: AbortSignal.timeout(2_000) } as const;
  const result = await generateChatReply(input);
  assert.deepEqual(result.response.links, [{ id: approval.id, name: approval.name }]);
  assert.equal(result.response.createProcessDescription, null);
  assert.match(requestBody, /Follow the latest user intent/);
  assert.match(requestBody, /Employee list/);
  assert.match(requestBody, /no approval was submitted/);
  assert.match(requestBody, /Request approval for that/);
  const unavailable = await generateChatReply({ ...input, workspace: { ...workspace, apps: [] } });
  assert.deepEqual(unavailable.response.links, []);
  assert.equal(unavailable.checks.appLinks, "failed");
  provider.mock.mockImplementation(async () => { throw new Error("synthetic provider failure"); });
  await assert.rejects(generateChatReply(input));
});

test("clarification resolves canonical options and suppresses premature actions", () => {
  const { response, checks } = resolveChatReply({ ...base, processIds: [equipment.id], showWorkQueue: true,
    createMap: { domainId: people.id, description: "Map of contractor onboarding" }, replyKind: "clarification",
    clarification: { reason: "managed_department", choices: [
      { targetId: people.id, label: "Model-generated name" }, { targetId: workplace.id, label: null },
    ] },
  }, workspace, "employee");
  assert.deepEqual(response.clarification, { reason: "managed_department", choices: [people.name] });
  assert.equal(response.createMap, null);
  assert.equal(response.showWorkQueue, false);
  assert.deepEqual(response.links, []);
  assert.deepEqual(checks, { reply: "failed", appLinks: "failed", workspaceActions: "failed" });
});

test("an answered choice cannot open a draft or setup after access changes", () => {
  const draft = { domainId: workplace.id, description: "Map of contractor onboarding" };
  const proposal = { ...base, answer: "Open a draft", replyKind: "answer" as const, createMap: draft,
    openAgentBuilderDomainId: workplace.id, createProcessDescription: "Draft a remote work process" };
  const member = resolveChatReply(proposal, workspace, "employee");
  assert.deepEqual(member.response.createMap, draft);
  assert.equal(member.response.openAgentBuilderDomainId, null);
  assert.equal(member.response.createProcessDescription, null);
  const changed = resolveChatReply(proposal, { ...workspace, departments: [people] }, "employee");
  assert.equal(changed.response.createMap, null);
  const owner = resolveChatReply(proposal, { ...workspace, manageableDepartments: workspace.departments }, "function_owner");
  assert.equal(owner.response.openAgentBuilderDomainId, workplace.id);
  assert.ok(owner.response.createProcessDescription);
});

test("process briefs reach the map generator without a second model drafting a form or rewriting the steps", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-process-brief-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected chat generation"); });
  const brief = "Create an onboarding process for Workplace Services. Confirm the badge before handing it over.";
  const input = { model: aiModel("synthetic-process-model"), role: "employee", workspace, guidance: null,
    messages: [{ role: "user", content: brief }], signal: AbortSignal.timeout(2_000) } as const;
  for (const role of ["employee", "function_owner"] as const) {
    const { response, handoff } = await generateChatReply({ ...input, role });
    assert.equal(handoff, "workshape-map-handoff");
    assert.equal(response.createProcessDescription, null);
    assert.deepEqual(response.createMap, { domainId: workplace.id, description: brief });
    assert.match(response.answer, /Workplace Services/);
  }
  const messages = [{ role: "user", content: "Can you draft a workflow for returning badges?" }] as const;
  const { response } = await generateChatReply({ ...input, messages });
  assert.deepEqual(response.clarification, { reason: "department", choices: [people.name, workplace.name] });
  assert.equal(response.createMap, null);
  const chosen = await generateChatReply({ ...input, messages: [...messages, { role: "assistant", content: response.answer,
    mapDepartmentChoices: response.clarification.choices }, { role: "user", content: workplace.name }] });
  assert.deepEqual(chosen.response.createMap, { domainId: workplace.id, description: messages[0].content });
  const outsider = await generateChatReply({ ...input, workspace: { apps: [], departments: [], manageableDepartments: [] } });
  assert.equal(outsider.response.createMap, null);
  assert.match(outsider.response.answer, /join a department/i);
  assert.equal(provider.mock.callCount(), 0);
});

test("map action text follows current department membership even when the model misstates access", () => {
  const createMap = { domainId: workplace.id, description: "Document onboarding and badge collection." };
  const proposal = { ...base, answer: "Ask a department admin to draft the process.", createMap };
  const member = resolveChatReply(proposal, workspace, "employee");
  assert.equal(member.response.source, "workspace");
  assert.match(member.response.answer, /Workplace Services/);
  assert.doesNotMatch(member.response.answer, /admin/);
  assert.deepEqual(member.response.createMap, createMap);
  const revoked = resolveChatReply({ ...proposal, answer: "You can draft this map." },
    { ...workspace, departments: [people] }, "employee");
  assert.equal(revoked.response.createMap, null);
  assert.match(revoked.response.answer, /unavailable/);
  assert.equal(revoked.checks.workspaceActions, "failed");
});

test("confirmed map choices use current membership and preserve the original draft request without calling the model", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-map-prompt-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const messages: ChatMessage[] = [
    { role: "user", content: "Map contractor onboarding and include the orientation handoff." },
    { role: "assistant", content: "Where should it belong?", mapDepartmentChoices: [people.name, workplace.name] },
    { role: "user", content: workplace.name },
  ];
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Model call is unexpected for a workspace handoff"); });
  const input = { model: aiModel("synthetic-map-model"), role: "employee", messages, workspace, guidance: null,
    signal: AbortSignal.timeout(2_000) } as const;
  const allowed = await generateChatReply(input);
  assert.deepEqual(allowed.response.createMap, { domainId: workplace.id, description: messages[0].content });
  assert.equal(allowed.response.source, "workspace");
  assert.equal(allowed.checks.workspaceActions, "passed");
  const denied = await generateChatReply({ ...input, workspace: { ...workspace, departments: [people] } });
  assert.equal(denied.response.createMap, null);
  assert.match(denied.response.answer, /unavailable/);
  const ambiguous = await generateChatReply({ ...input, workspace: { ...workspace, departments: [workplace, { ...workplace, id: people.id }] } });
  assert.equal(ambiguous.response.createMap, null);
  assert.equal(ambiguous.response.clarification?.reason, "department");
  assert.equal(provider.mock.callCount(), 0);
});

test("a direct app reply keeps only installed catalog links and table chat suppresses workspace output", () => {
  const proposal = { ...base, processIds: [equipment.id], showWorkQueue: true, replyKind: "answer" as const };
  assert.deepEqual(resolveChatReply(proposal, workspace, "employee").response.links,
    [{ id: equipment.id, name: equipment.name }]);
  assert.equal(resolveChatReply(proposal, { ...workspace, apps: [] }, "employee").checks.appLinks, "failed");
  const table = resolveChatReply(proposal, workspace, "function_owner", true);
  assert.deepEqual(table.response.links, []);
  assert.equal(table.response.showWorkQueue, false);
  assert.equal(table.response.clarification, null);
});

test("an exact named lookup replaces incompatible links and prose using the current published catalog", () => {
  const catalog = { ...workspace, apps: [equipment, homeEquipment] };
  const lookup = "Where’s the Home Office Equipment app?";
  const proposal = { ...base, answer: "Choose Office Equipment.", processIds: [equipment.id], openLandscape: true };
  for (const processIds of [[equipment.id], [equipment.id, homeEquipment.id], [people.id]]) {
    const { response, checks } = resolveChatReply({ ...proposal, processIds }, catalog, "employee", false, lookup);
    assert.deepEqual(response.links, [{ id: homeEquipment.id, name: homeEquipment.name }]);
    assert.equal(response.answer, "Open “Home Office Equipment” to start your request.");
    assert.equal(response.namedAppLinkCorrected, true);
    assert.equal(response.openLandscape, false);
    assert.equal(checks.appLinks, "failed");
    assert.equal(checks.workspaceActions, "failed");
  }
  const correct = resolveChatReply({ ...proposal, processIds: [homeEquipment.id], openLandscape: false }, catalog, "employee", false, lookup);
  assert.equal(correct.response.source, "ai");
  assert.equal(correct.checks.appLinks, "passed");
  assert.equal(resolveChatReply(proposal, catalog, "employee", true, lookup).response.links.length, 0);
  for (const [input, updated] of [
    ["Which form works for a replacement monitor?", catalog],
    ["Find Home Office Equipment and compare it with the office app.", catalog],
    [lookup, workspace],
    [lookup, { ...catalog, apps: [...catalog.apps, { ...homeEquipment, id: people.id }] }],
  ] as const) {
    assert.equal(resolveChatReply(proposal, updated, "employee", false, input).response.namedAppLinkCorrected, undefined);
  }
});

test("the chat benchmark names a corrected app link as a model failure", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-app-link-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    const { model } = JSON.parse(String(request.body));
    const output = { ...base, answer: "Use Office Equipment.", processIds: [equipment.id], replyKind: "answer", clarification: null };
    return Response.json({ id: "wrong_app_response", created_at: 1, model, status: "completed",
      output: [{ id: "wrong_app_message", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ conversationContext: null, ...output }), annotations: [] }] }],
      usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } });
  });
  const email = "named-app@example.invalid";
  createAccount({ email, name: "Named app benchmark", role: "employee", password: "Synthetic fixture password 201" });
  const caller = accountByEmail(email)!;
  await runChatBenchmark(caller, "accuracy", { suite: "conversation" });
  const result = latestChatBenchmark(caller, { suite: "conversation" })?.cases.find(({ name }) => name === "Exact named app");
  assert.ok(result);
  assert.equal(result.standard, "contract_failed");
  assert.deepEqual(result.standardFindings, ["corrected_named_app_link"]);
  assert.deepEqual(result.guidedFindings, ["corrected_named_app_link"]);
});

test("an explicit app draft handoff keeps the brief and checks the function owner role", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-app-handoff-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const brief = "Draft a remote-work request app. The manager reviews, and HR reviews requests from abroad after the manager.";
  const messages = [{ role: "user", content: `${brief} Open the draft editor.` }] as const;
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Model path for compound request"); });
  const input = { model: aiModel("synthetic-app-model"), role: "function_owner", messages, workspace, guidance: null,
    signal: AbortSignal.timeout(2_000) } as const;

  const allowed = await generateChatReply(input);
  assert.equal(allowed.handoff, "workshape-app-handoff");
  assert.deepEqual(allowed.response, { answer: "Open the request form editor to review your draft.",
    source: "workspace", links: [], departmentRename: null, clarification: null, conversationContext: null,
    createProcessDescription: brief, createMap: null, showWorkQueue: false, openLandscape: false,
    openAgentBuilderDomainId: null, openTemplateSetupDomainId: null });
  assert.equal(allowed.checks.workspaceActions, "passed");
  const denied = await generateChatReply({ ...input, role: "hr" });
  assert.equal(denied.response.createProcessDescription, null);
  assert.match(denied.response.answer, /HR function owner/);
  const formBrief = "Draft a request form for remote equipment. The manager reviews requests.";
  const form = await generateChatReply({ ...input,
    messages: [{ role: "user", content: `${formBrief} Open the request form editor.` }],
  });
  assert.equal(form.response.createProcessDescription, formBrief);
  assert.equal(provider.mock.callCount(), 0);

  await assert.rejects(generateChatReply({ ...input,
    messages: [{ role: "user", content: `${brief} Open agent setup. Open the draft editor.` }],
  }), /Model path for compound request/);
  await assert.rejects(generateChatReply({ ...input,
    messages: [{ role: "user", content: "Draft a process map for the onboarding app. Open the draft editor." }],
  }), /Model path for compound request/);
  assert.equal(provider.mock.callCount(), 2);
});

test("inconsistent clarification output offers no actions", () => {
  const { response, checks } = resolveChatReply({ ...base, showWorkQueue: true, replyKind: "clarification", clarification: null },
    workspace, "function_owner");
  assert.equal(response.showWorkQueue, false);
  assert.equal(response.clarification, null);
  assert.equal(checks.reply, "failed");
});

test("duplicate resource names do not become ambiguous one-click answers", () => {
  const apps = [equipment, { ...equipment, id: workplace.id }];
  const { response, checks } = resolveChatReply({ ...base, answer: "Which equipment app do you mean?", replyKind: "clarification",
    clarification: { reason: "app", choices: [{ targetId: equipment.id, label: null }] } },
  { ...workspace, apps }, "employee");
  assert.deepEqual(response.clarification, { reason: "app", choices: [] });
  assert.equal(checks.reply, "failed");
});

test("Jev is limited to the function owner's built-in benchmark", async () => {
  const owner = { id: "fixture", role: "function_owner", name: "Fixture", email: "fixture@example.invalid", manager_id: null } as const;
  await assert.rejects(runChatBenchmark({ ...owner, role: "employee" }, "accuracy", { suite: "core" }, true), /function owner/);
  await assert.rejects(runChatBenchmark(owner, "accuracy", { caseId: people.id }, true), /built-in/);
  await assert.rejects(runChatBenchmark(owner, "accuracy", { regressionCaseIds: [] }, true), /built-in/);
});

test("Jev validates the response, abstains on uncertainty, and keeps safe failure metadata", async (t) => {
  const state = { conversation: [{ role: "user", content: "Where is the fictional form?" }],
    fictionalWorkspace: { apps: ["Fictional form"], departments: [], manageableDepartments: [], role: "employee" },
    displayedReply: { text: "Use the fictional form", navigation: ["Fictional form"], choices: undefined } };
  const previous = process.env.WORKSHAPE_JEV_API_KEY;
  process.env.WORKSHAPE_JEV_API_KEY = "synthetic-test-key";
  t.after(() => {
    if (previous === undefined) delete process.env.WORKSHAPE_JEV_API_KEY;
    else process.env.WORKSHAPE_JEV_API_KEY = previous;
  });
  const response = (values: number[]) => Response.json({ model: "jev-fixture",
    answers: { task_fit: { type: "score", score: 1.2, probabilities: values.reduce((dist, n, i) => ({ ...dist, [i]: n }), {}) },
      reason: { type: "choice", choice: "none" } },
    usage: { input_tokens: 12, output_tokens: 2 } });
  let distribution = [0.03, 0.07, 0.9];
  const fetch = t.mock.method(globalThis, "fetch", async (_url: string, _init: RequestInit) => response(distribution));
  const score = await assessSyntheticReply(state, AbortSignal.timeout(1_000));
  assert.equal(score.status, "scored");
  assert.equal(score.score, 3);
  assert.equal(score.reason, "none");
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, "https://api.typesafe.ai/v1/systemone");
  assert.ok(options);
  assert.deepEqual(JSON.parse(JSON.parse(String(options.body)).state).conversation, state.conversation);
  distribution = [0.25, 0.4, 0.35];
  const uncertain = await assessSyntheticReply(state, AbortSignal.timeout(1_000));
  assert.equal(uncertain.status, "abstained");
  assert.equal(uncertain.score, null);
  distribution = [1, 1, 1];
  const invalid = await assessSyntheticReply(state, AbortSignal.timeout(1_000));
  assert.equal(invalid.status, "unavailable");
  assert.equal(invalid.failure, "invalid_response");
});

test("repeated confirmed failures suggest guidance without changing the active prompt", () => {
  const caseA = { name: "Ambiguous map", expectation: "Ask who owns it", standard: "scenario_failed",
    guided: "scenario_failed", guidedFindings: ["department_question_missing"] } as const;
  const failure = { ...caseA, guidedFindings: [...caseA.guidedFindings] };
  assert.equal(guidanceForBenchmarkFailures([failure]), undefined);
  assert.equal(guidanceForBenchmarkFailures([failure, { ...failure, name: "Wrong next step" }]), "completeness");
  assert.equal(guidanceForBenchmarkFailures([failure, { ...failure, name: "Unavailable", guided: "unavailable" }]), undefined);
});

test("chat action suggestions cannot claim the application completed an operation", () => {
  for (const answer of ["I have opened your work queue for you.", "I've submitted your request.", "Your request has been approved."]) {
    const { response, checks } = resolveChatReply({ ...base, answer, showWorkQueue: true }, workspace, "employee");
    assert.match(response.answer, /suggested next step/);
    assert.equal(checks.reply, "failed");
  }
  const noAction = resolveChatReply({ ...base, answer: "I have renamed the department." }, workspace, "employee");
  assert.match(noAction.response.answer, /No changes or requests/);
  const accurate = "No approval was submitted. Open the form to review the requirements.";
  assert.equal(resolveChatReply({ ...base, answer: accurate }, workspace, "employee").response.answer, accurate);
});

test("conversation context carries corrections as data without authorizing actions", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-context-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const before = { task: "Employee update", employee: "Morgan Example", department: "Finance", change: "Department transfer" };
  const after = { ...before, department: "People and Culture", change: "Reporting line change" };
  t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    const raw = String(request.body);
    assert.match(raw, /Morgan Example/);
    assert.match(raw, /Reporting line change/);
    const output = { ...base, answer: "The HR function owner can review the Employee list.", replyKind: "answer", clarification: null,
      conversationContext: after, createProcessDescription: "A form the employee cannot create" };
    return Response.json({ id: "context_response", created_at: 1, model: "synthetic-context", status: "completed",
      output: [{ id: "context_message", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify(output), annotations: [] }] }],
      usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } });
  });
  const result = await generateChatReply({ model: aiModel("synthetic-context"), role: "employee", workspace, guidance: null,
    context: before, messages: [{ role: "user", content: "Correction: Reporting line change in People and Culture." }], signal: AbortSignal.timeout(2_000) });
  assert.deepEqual(result.response.conversationContext, after);
  assert.equal(result.response.createProcessDescription, null);
  const hypothetical = "After your request has been submitted, a manager reviews it.";
  assert.equal(resolveChatReply({ ...base, answer: hypothetical }, workspace, "employee").response.answer, hypothetical);
});

test("the direct draft shortcut carries reviewed context into the form brief", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-context-handoff-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected model request for direct handoff"); });
  const result = await generateChatReply({ model: aiModel("synthetic-context-handoff"), role: "function_owner", workspace,
    context: { task: "Reporting change approval", employee: "Morgan Example", department: "People and Culture", change: "Change reporting manager" },
    messages: [{ role: "user", content: "Draft a request form for that. Open the draft editor." }], guidance: null, signal: AbortSignal.timeout(2_000) });
  assert.match(result.response.createProcessDescription ?? "", /Morgan Example/);
  assert.match(result.response.createProcessDescription ?? "", /People and Culture/);
  assert.match(result.response.createProcessDescription ?? "", /Change reporting manager/);
});

test("a direct improvement resolves the saved map without generating chat text or trusting a stale choice", async (t) => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-map-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const provider = t.mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected chat generation"); });
  const map = { id: crypto.randomUUID(), name: "New Hire", domainId: people.id };
  const other = { ...map, id: crypto.randomUUID(), name: "New hire process", domainId: workplace.id };
  const description = "enhance the new hire process";
  const messages: ChatMessage[] = [
    { role: "user", content: "How many journals?" }, { role: "assistant", content: "Check the table." },
    { role: "user", content: description },
  ];
  const input = { model: aiModel("synthetic"), role: "employee", workspace: { ...workspace, savedMaps: () => [map] },
    guidance: null, signal: AbortSignal.timeout(2000), messages } as const;
  const action = { mapId: map.id, domainId: map.domainId, description };
  const result = await generateChatReply(input);
  assert.deepEqual(result.response.createMap, action);
  for (const content of ["Complete new hire process", "Please finish the new hire workflow"]) {
    const completion = await generateChatReply({ ...input, messages: [{ role: "user", content }] });
    assert.deepEqual(completion.response.createMap, { ...action, description: content });
  }
  assert.equal(result.handoff, "workshape-map-handoff");
  const both = { ...workspace, savedMaps: () => [map, other] };
  const { response } = await generateChatReply({ ...input, workspace: both });
  assert.deepEqual(response.clarification, { reason: "department", choices: [people.name, workplace.name] });
  assert.equal(response.createMap, null);
  const selection: ChatMessage[] = [...messages, { role: "assistant", content: response.answer },
    { role: "user", content: people.name }];
  const chosen = await generateChatReply({ ...input, workspace: both, messages: selection });
  assert.deepEqual(chosen.response.createMap, action);
  const denied = await generateChatReply({ ...input, workspace: { ...both, departments: [workplace] }, messages: selection });
  assert.equal(denied.response.createMap, null);
  assert.equal(denied.response.clarification?.reason, "scope");
  const current = await generateChatReply({ ...input, workspace: { ...both, currentMapId: other.id },
    messages: [{ role: "user", content: "Could you improve this workflow?" }] });
  assert.equal(current.response.createMap?.mapId, other.id);
  assert.equal(provider.mock.callCount(), 0);
});
