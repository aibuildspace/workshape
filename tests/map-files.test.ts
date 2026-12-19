import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { createAgent, saveAgent } from "../src/lib/agents";
import { approveDepartmentMap, downloadMapFile, readDepartmentMap, saveDepartmentMap } from "../src/lib/department-process-maps";
import { departmentMapSchema, newAiDepartmentMapSchema } from "../src/lib/department-map-schema";
import { askProcessMaps, mapQuestionSources, suggestionInput, suggestProcessMap } from "../src/lib/map-assistant";
import { arrangeMap, mapOrder, placeMissingSteps } from "../src/lib/map-layout";
import { importMapMarkdown, mapFileNames, mapMarkdown } from "../src/lib/map-markdown";
import { mapDirectory } from "../src/lib/process-landscape";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { createDomain, saveDefinition, setDomainMember } from "../src/lib/workflow";

const directory = mkdtempSync(join(tmpdir(), "workshape-files-"));
process.env.WORKSHAPE_DB = join(directory, "test.sqlite");
after(() => rmSync(directory, { recursive: true, force: true }));

function account(name: string, role: "function_owner" | "employee" = "employee") {
  const email = `${name}@maps.invalid`;
  createAccount({ email, name, role, password: "Fixture password only" });
  return accountByEmail(email)!;
}

const outline = "# Visitor badges\n1. Receive request\n2. Print badge\n3. Collect badge";
const map = importMapMarkdown(outline, "test.md");

test("a Markdown diagram round trip preserves positions and loops and cannot import approval or executable graph text", () => {
  const original = structuredClone(map);
  original.steps[1].label = 'Check "badge"\n```\nclick s0 "javascript:noop"';
  original.steps[1].kind = "decision";
  original.connections[1].label = "Approved";
  original.connections.push({ from: "step_2", to: "step_1", label: "Retry | <> &" });
  original.questions = ["Who collects the badge?"];
  const files = mapMarkdown(original, []);
  assert.equal(files["notes.md"], outline);
  assert.match(files["overview.md"], /Approved → 3. Collect badge/);
  assert.match(files["diagram.md"], /```mermaid\nflowchart LR/);
  assert.doesNotMatch(files["diagram.md"], /\nclick s0/);
  assert.deepEqual(importMapMarkdown(files["diagram.md"], "diagram.md"), original);
  const bad = files["diagram.md"].replace('"connections":', '"approvedVersion": 3, "connections":');
  assert.throws(() => importMapMarkdown(bad, "diagram.md"), /invalid/);
  assert.throws(() => importMapMarkdown("```workshape-map-v1\nbad\n```", "diagram.md"), /invalid/);
  assert.throws(() => importMapMarkdown("- Step\n".repeat(31), "list.md"), /30 list items/);
  assert.throws(() => importMapMarkdown("# Heading only", "list.md"), /list of steps/);
  assert.throws(() => importMapMarkdown("A".repeat(16001), "list.md"), /16,000/);
});

test("arranging decision branches separates peers, rejoins paths and terminates on a cycle", () => {
  const flow = importMapMarkdown("# Choices\n- Start\n- Review\n- Accept\n- Decline\n- Done", "test.md");
  flow.steps[1].kind = "decision";
  flow.connections = [[1, 2], [2, 3], [2, 4], [3, 5], [4, 5], [4, 2]].map(([from, to]) =>
    ({ from: `step_${from}`, to: `step_${to}`, label: "" }));
  const arranged = arrangeMap(flow);
  const [, decision, yes, no, end] = arranged.steps.map((step) => step.position!);
  assert.equal(yes.x, no.x);
  assert.notEqual(yes.y, no.y);
  assert.ok(decision.x < yes.x && yes.x < end.x);
  assert.deepEqual(arranged.connections, flow.connections);
  assert.deepEqual(arrangeMap(arranged), arranged);
});

test("step numbers follow branch order up to a join, even when the provider lists boxes out of order", () => {
  const flow = importMapMarkdown("- Entry\n- Check\n- Accept\n- Return\n- Finish", "approval.md");
  flow.steps[1].kind = "decision";
  flow.steps.reverse();
  flow.connections = [[1, 2], [2, 3], [2, 4], [3, 5], [4, 5]].map(([from, to]) =>
    ({ from: `step_${from}`, to: `step_${to}`, label: "" }));
  const arranged = arrangeMap(flow);
  const { boxes, visited } = mapOrder(arranged);
  assert.deepEqual([...visited], ["step_1", "step_2", "step_3", "step_4", "step_5"]);
  assert.ok(boxes.get("step_3")!.position!.y < boxes.get("step_4")!.position!.y);
  assert.match(mapMarkdown(arranged, [])["overview.md"], /### 5\. Finish/);
  assert.deepEqual(flow.steps.map((step) => step.id), arranged.steps.map((step) => step.id));
});

test("long outlines wrap between steps, remain in bounds and preserve all links", () => {
  const outline = Array.from({ length: 30 }, (_, i) => `- Step ${i + 1}`).join("\n");
  const flow = importMapMarkdown(outline, "thirty.md");
  const positions = flow.steps.map((step) => step.position!);
  assert.equal(new Set(positions.map((point) => JSON.stringify(point))).size, 30);
  assert.ok(new Set(positions.map((point) => point.y)).size > 1);
  assert.ok(Math.max(...positions.map((point) => point.x)) < 2000);
  assert.equal(flow.connections.length, 29);
  assert.deepEqual(arrangeMap(flow), flow);
  assert.deepEqual(importMapMarkdown(mapMarkdown(flow, [])["diagram.md"], "diagram.md"), flow);
});

test("adding steps keeps manual positions and finds space near the edge of the canvas", () => {
  const flow = structuredClone(map);
  flow.steps[0].position = { x: 9700, y: 10000 };
  flow.steps[2].position = { x: 10000, y: 10000 };
  delete flow.steps[1].position;
  const result = placeMissingSteps(flow);
  assert.deepEqual(result.steps[0], flow.steps[0]);
  assert.deepEqual(result.steps[2], flow.steps[2]);
  assert.ok(result.steps[1].position!.y < 9800);
  assert.deepEqual(departmentMapSchema.parse(result), result);
  assert.deepEqual(placeMissingSteps(result), result);
  assert.equal(flow.steps[1].position, undefined);
});

test("map writes, private downloads, approvals and AI questions respect membership and revision", async (t) => {
  const owner = account("owner", "function_owner"), member = account("member"), outsider = account("outsider");
  const people = createDomain(owner, "People"), ops = createDomain(owner, "Operations");
  setDomainMember(owner, people.id, member.id, "user");
  const draft = saveDepartmentMap(member, people.id, null, 0, map);
  const other = saveDepartmentMap(owner, ops.id, null, 0, { ...map, name: "Private map" });
  approveDepartmentMap(owner, ops.id, other.id, 1);
  const folder = join(process.env.WORKSHAPE_DB + ".maps", draft.id);
  assert.deepEqual(readdirSync(folder).sort(), [...mapFileNames].sort());
  for (const name of mapFileNames) {
    assert.equal(readFileSync(join(folder, name), "utf8"), downloadMapFile(member, people.id, draft.id, 1, name));
    assert.equal(statSync(join(folder, name)).mode & 0o077, 0);
    assert.throws(() => downloadMapFile(outsider, people.id, draft.id, 1, name), /unavailable/);
    assert.throws(() => downloadMapFile(owner, ops.id, draft.id, 1, name), /unavailable/);
  }
  assert.throws(() => saveDepartmentMap(outsider, people.id, draft.id, 1, { ...map, notes: "denied" }), /unavailable/);
  assert.throws(() => approveDepartmentMap(member, people.id, draft.id, 1), /admin/);
  assert.throws(() => mapQuestionSources(member, null), /No approved/);
  assert.throws(() => mapQuestionSources(member, ops.id), /unavailable/);
  assert.deepEqual(mapDirectory(outsider), { departments: [], maps: [] });
  approveDepartmentMap(owner, people.id, draft.id, 1);
  const updated = { ...map, notes: "## Changed draft", name: "../visitor-badges" };
  saveDepartmentMap(member, people.id, draft.id, 1, updated);
  assert.throws(() => saveDepartmentMap(member, people.id, draft.id, 1, map), /changed/);
  assert.throws(() => downloadMapFile(member, people.id, draft.id, 1, "notes.md"), /changed/);
  assert.equal(readFileSync(join(folder, "notes.md"), "utf8"), updated.notes);
  assert.equal(mapQuestionSources(member, null).length, 1);
  assert.equal(mapQuestionSources(member, null)[0].notes, outline);
  assert.equal(mapQuestionSources(owner, null).length, 2);
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-fixture-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const provider = t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    const body = String(request.body);
    assert(!body.includes("Changed draft") && !body.includes("Private map"));
    assert(body.includes("Print badge"));
    const result = { answer: "Print the badge.", mapIds: [other.id, draft.id] };
    return Response.json({ id: "r1", model: "fixture", status: "completed", created_at: 1,
      output: [{ id: "m1", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify(result), annotations: [] }] }],
      usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 } });
  });
  const reply = await askProcessMaps(member, { question: "Which step?", domainId: null }, AbortSignal.timeout(3000));
  assert.deepEqual(reply.result.sources.map(({ id }) => id), [draft.id]);
  const input = { mapId: draft.id, revision: 2, description: "Suggest improvements for this map." };
  assert.throws(() => suggestProcessMap(outsider, people.id, input, [], AbortSignal.timeout(3000)), /unavailable/);
  assert.throws(() => suggestProcessMap(member, people.id, { ...input, revision: 1 }, [], AbortSignal.timeout(3000)), /changed/);
  assert.equal(provider.mock.callCount(), 1);
  const proposed = { ...map, notes: "## Scope and triggers\n\nThe visitor requests a badge.",
    steps: map.steps.map(({ id, label, kind, owner, detail, sourceIds }) => ({ id, label, kind, owner, detail, sourceIds })) };
  assert.equal(newAiDepartmentMapSchema.safeParse({ map: { ...proposed, notes: " " } }).success, false);
  let response: unknown = { map: proposed, gaps: [], reply: "Reception checks the visitor’s identity." };
  provider.mock.mockImplementation(async () => Response.json({ id: "r2", model: "fixture", status: "completed", created_at: 1,
    output: [{ id: "m2", type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify(response), annotations: [] }] }],
    usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 } }));
  const fresh = await suggestProcessMap(member, people.id, { ...input, mapId: null, revision: 0 }, [], AbortSignal.timeout(3000));
  assert.equal(fresh.result.map?.notes, proposed.notes);
  // The new step lands in the middle of a row already occupied by the
  // saved map. The model is not responsible for moving those boxes.
  proposed.steps.splice(1, 0, { ...proposed.steps[1], id: "check", label: "Verify identity", owner: "Reception",
    sourceIds: ["tool:unavailable"] });
  proposed.connections = [{ from: "step_1", to: "check", label: "" }, { from: "check", to: "step_2", label: "" },
    proposed.connections[1]];
  const edit = await suggestProcessMap(member, people.id, input, [], AbortSignal.timeout(3000));
  assert.ok(edit.result.map);
  assert.equal(edit.result.map.notes, updated.notes);
  for (const step of updated.steps) assert.deepEqual(edit.result.map.steps.find(({ id }) => id === step.id), step);
  const added = edit.result.map.steps[1];
  assert.equal(added.owner, "Reception");
  assert.deepEqual(added.sourceIds, []);
  assert.ok(added.position);
  assert.ok(updated.steps.every((step) => step.position!.y !== added.position!.y));
  const sent = String(provider.mock.calls.at(-1)!.arguments[1]?.body);
  assert.ok(sent.includes("Changed draft"));
  assert.ok(!sent.includes("People") && !sent.includes("position"));
  const history = [{ message: input.description, reply: edit.result.reply }];
  const conversation = { history, proposal: edit.result.map, question: "Which document should Reception check?" };
  const next = suggestionInput.parse({ ...input, description: "Photo ID", conversation });
  assert.equal(suggestionInput.safeParse({ ...input, description: " ", conversation }).success, false);
  assert.equal(suggestionInput.safeParse({ ...input, conversation: { ...conversation, history: Array(7).fill(history[0]) } }).success, false);
  assert.equal(suggestionInput.safeParse({ ...input, conversation: { ...conversation, proposal: { ...proposed, approvedVersion: 1 } } }).success, false);
  assert.throws(() => suggestProcessMap(outsider, people.id, next, [], AbortSignal.timeout(3000)), /unavailable/);
  assert.throws(() => suggestProcessMap(member, people.id, { ...next, revision: 1 }, [], AbortSignal.timeout(3000)), /changed/);
  proposed.steps[1].detail = "Verify photo ID";
  response = { response: { type: "revision", gaps: [], map: proposed, reply: "I added the photo ID check." } };
  const followUp = await suggestProcessMap(member, people.id, next, [], AbortSignal.timeout(3000));
  assert.equal(followUp.result.map?.steps[1].detail, "Verify photo ID");
  assert.deepEqual(followUp.result.map?.steps[1].position, added.position);
  const prompt = String(provider.mock.calls.at(-1)!.arguments[1]?.body);
  for (const value of [conversation.question, history[0].reply, input.description, "Verify identity", "Photo ID"]) assert.ok(prompt.includes(value));
  assert.ok(!prompt.includes("tool:unavailable") && !prompt.includes("position"));
  response = { response: { type: "advice", reply: "Reception checks photo ID.", suggestions: [] } };
  const answer = await suggestProcessMap(member, people.id, { ...next, description: "Who checks it?" }, [], AbortSignal.timeout(3000));
  assert.deepEqual(answer.result, { reply: "Reception checks photo ID.", suggestions: [], map: null });
  const enhancement = { ...input, description: "Enhance the visitor badges process", conversation: { history: [] } };
  // Direct edits require a complete revision. Advice alone cannot satisfy them.
  await assert.rejects(suggestProcessMap(member, people.id, enhancement, [], AbortSignal.timeout(3000)));
  const suggestions = [{ title: "Name the reviewer", detail: "Clarify who signs off." },
    { title: "Explain the ID check", detail: "Name the required ID." }];
  const options = { message: "Suggest two improvements", reply: "Two steps could be clearer.", suggestions };
  const choice = suggestionInput.parse({ ...input, description: "Use the second suggestion only.",
    conversation: { history: [options], proposal: edit.result.map } });
  await assert.rejects(suggestProcessMap(member, people.id, choice, [], AbortSignal.timeout(3000)));
  response = { response: { type: "revision", gaps: [], map: proposed, reply: "The step now specifies photo ID." } };
  const selection = await suggestProcessMap(member, people.id, choice, [], AbortSignal.timeout(3000));
  assert.equal(selection.result.map?.steps[1].detail, "Verify photo ID");
  const sentChoice = String(provider.mock.calls.at(-1)!.arguments[1]?.body);
  assert.ok(sentChoice.includes("selectedSuggestion") && sentChoice.includes(options.reply));
  const improvement = await suggestProcessMap(member, people.id, enhancement, [], AbortSignal.timeout(3000));
  assert.equal(improvement.result.map?.notes, updated.notes);
  assert.equal(improvement.result.map?.steps[1].detail, "Verify photo ID");
  assert.deepEqual(readDepartmentMap(member, people.id, draft.id).map, updated);
  provider.mock.mockImplementation(async () => new Response("Provider unavailable", { status: 503 }));
  await assert.rejects(suggestProcessMap(member, people.id, input, [], AbortSignal.timeout(3000)));
  assert.deepEqual(readDepartmentMap(member, people.id, draft.id).map, updated);
  assert.equal(readFileSync(join(folder, "notes.md"), "utf8"), updated.notes);
  // Simulate a file-system error, then repair the mirror without another revision.
  rmSync(folder, { recursive: true });
  writeFileSync(folder, "blocked");
  const failed = saveDepartmentMap(member, people.id, draft.id, 2, map);
  assert.match(failed.fileError!, /Draft saved/);
  assert.equal(failed.revision, 3);
  rmSync(folder);
  assert.equal(saveDepartmentMap(member, people.id, draft.id, 3, map).revision, 3);
  assert.equal(readFileSync(join(folder, "notes.md"), "utf8"), outline);
});

test("map chat turns a completion brief and follow-up confirmations into a grounded preview", async (t) => {
  const owner = account("draft-owner", "function_owner"), member = account("draft-member");
  const department = createDomain(owner, "Drafting"), other = createDomain(owner, "Elsewhere");
  setDomainMember(owner, department.id, member.id, "user");
  for (const templateId of ["recruitment", "employee-lifecycle"]) {
    approveWorkspaceTemplate(owner, { templateId, domainId: department.id, newDomainName: "", proposalId: null });
  }
  const form = saveDefinition(owner, { id: null, revision: 0, ownerId: owner.id, hrReviewerId: "", questions: [],
    draft: { name: "New hire equipment", purpose: "Prepare equipment.", escalation: null,
      fields: [{ key: "kit", label: "Starter equipment", type: "text", required: true, options: [] }] } }, true, department.id);
  const formId = `app:${form.id}:v1`;
  const reference = importMapMarkdown("# New hire orientation\n- Employee arrives\n- Tour the lab\n- Orientation complete", "reference.md");
  const approved = saveDepartmentMap(owner, department.id, null, 0, reference);
  approveDepartmentMap(owner, department.id, approved.id, 1);
  saveDepartmentMap(owner, department.id, approved.id, 1, { ...reference, name: "New hire unpublished edit" });
  const privateMap = saveDepartmentMap(owner, other.id, null, 0, { ...reference, name: "New hire private map" });
  approveDepartmentMap(owner, other.id, privateMap.id, 1);
  const start = importMapMarkdown("# New hire\n- New hire", "start.md");
  const saved = saveDepartmentMap(member, department.id, null, 0, start);
  const input = { mapId: saved.id, revision: 1, description: "complete new hire process", conversation: { history: [] } };
  const history = [
    { message: input.description, reply: "Should the map include recruitment?" },
    { message: "yes", reply: "Should I include selection too?" },
    { message: "yes please", reply: "Should the map start with recruiting or with offer acceptance?" },
  ];
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "fixture-only";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  let response: unknown = { type: "advice", reply: "Should I draft it?", suggestions: [] };
  let body = "";
  t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    body = String(request.body);
    return Response.json({ id: "r1", model: "fixture", status: "completed", created_at: 1,
      output: [{ id: "m1", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ response }), annotations: [] }] }],
      usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 } });
  });
  const send = (description: string, turns: typeof history = []) => suggestProcessMap(member, department.id,
    { ...input, description, conversation: { history: turns } }, [], AbortSignal.timeout(3000));
  await assert.rejects(send(input.description));
  for (const [i, answer] of ["yes", "yes please", "all"].entries()) {
    await assert.rejects(send(answer, history.slice(0, i + 1)));
    assert.ok(body.includes("originalDraftRequest"));
  }
  for (const text of ["Starter equipment", "manager makes the final decision", "Manager recommendation",
    "Confirm equipment and account readiness", "Tour the lab", formId]) assert.ok(body.includes(text), text);
  for (const text of ["unpublished edit", "private map", "recruitment_candidates", "lifecycle.checklist.v1", member.email])
    assert.ok(!body.includes(text), text);
  assert.equal((await send("How would you complete this process?", history)).result.map, null);
  assert.equal((await send("yes", [{ message: "Explain interviews", reply: "Would you like examples?" }])).result.map, null);
  response = { type: "revision", gaps: [], reply: "I can draft that.",
    map: { ...start, steps: start.steps.map(({ position, ...step }) => step) } };
  await assert.rejects(send(input.description), /no new process path/);
  const complete = importMapMarkdown("# New hire\n- Hiring need identified\n- Interview candidates\n- Request equipment\n- Run orientation\n- Onboarding complete", "complete.md");
  complete.steps[1].sourceIds = ["tool:recruitment"];
  complete.steps[2].sourceIds = [formId, "tool:uninstalled"];
  complete.steps[3].sourceIds = ["tool:employee-lifecycle"];
  response = { type: "revision", gaps: [], reply: "Included recruitment through onboarding.",
    map: { ...complete, steps: complete.steps.map(({ position, ...step }) => step) } };
  const preview = (await send("all", history)).result.map;
  assert.deepEqual(preview?.steps.flatMap((step) => step.sourceIds), ["tool:recruitment", formId, "tool:employee-lifecycle"]);
  assert.deepEqual(readDepartmentMap(member, department.id, saved.id).map, start);
});

test("Find resources validates active agents, preserves existing links and only previews additions", async (t) => {
  const owner = account("link-owner", "function_owner"), member = account("link-member");
  const { id } = createDomain(owner, "Contract review");
  setDomainMember(owner, id, member.id, "user");
  approveWorkspaceTemplate(owner, { templateId: "employee-lifecycle", domainId: id, newDomainName: "", proposalId: null });
  const agent = (domainId: string, name: string, activate: boolean) => {
    const instructions = "Internal instructions do not belong in the map.";
    const item = createAgent(owner, { domainId, templateId: "contract-obligations", name, instructions });
    if (activate) saveAgent(owner, item.id, { expectedRevision: 1, name, instructions, activate });
    return "agent:" + item.id;
  };
  const active = agent(id, "Obligation finder", true);
  const inactive = agent(id, "Unfinished setup", false);
  const foreign = agent(createDomain(owner, "Private agents").id, "External setup", true);
  const original = importMapMarkdown("# Contracts\n- Signature\n- Extract obligations\n- Record renewal\n- Complete", "test.md");
  original.steps[1].sourceIds = ["object:employees"];
  const saved = saveDepartmentMap(member, id, null, 0, original);
  const input = { mapId: saved.id, revision: 1, description: "Find and link resources for each step. Flag any missing capabilities.",
    conversation: { history: [] } };
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "fixture-only";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const gap = { stepId: original.steps[2].id, need: "Track renewal dates" };
  const matches = { links: [
    { stepId: original.steps[1].id, sourceIds: [foreign, inactive, active, active, "tool:unknown"] },
    { stepId: "invented", sourceIds: [active] },
  ], gaps: [gap, gap, { stepId: "invented", need: "Ignored" }] };
  let prompt = "";
  const provider = t.mock.method(globalThis, "fetch", async (_url: string, request: RequestInit) => {
    prompt = String(request.body);
    return Response.json({ id: "r1", model: "fixture", status: "completed", created_at: 1,
      output: [{ id: "m1", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify(matches), annotations: [] }] }],
      usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 } });
  });
  const send = () => suggestProcessMap(member, id, input, [], AbortSignal.timeout(3000));
  const { result } = await send();
  const expected = structuredClone(original);
  expected.steps[1].sourceIds.push(active);
  assert.deepEqual(result.map, expected);
  assert.ok("discovery" in result);
  assert.deepEqual(result.discovery.gaps, [gap]);
  assert.ok(prompt.includes("Obligation finder") && prompt.includes(active));
  for (const value of [inactive, foreign, "Internal instructions", "Unfinished setup", "External setup"])
    assert.ok(!prompt.includes(value));
  assert.deepEqual(readDepartmentMap(member, id, saved.id).map, original);
  const again = await suggestProcessMap(member, id, { ...input, conversation: { history: [], proposal: expected } },
    [], AbortSignal.timeout(3000));
  assert.equal(again.result.map, null);
  assert.ok("discovery" in again.result);
  assert.deepEqual(again.result.discovery?.gaps, [gap]);
  provider.mock.mockImplementation(async () => new Response("Unavailable", { status: 503 }));
  await assert.rejects(send());
  assert.throws(() => saveDepartmentMap(member, id, saved.id, 1, {
    ...original, steps: original.steps.map((step) => ({ ...step, sourceIds: [foreign] })),
  }), /unavailable/);
  assert.equal(saveDepartmentMap(member, id, saved.id, 1, expected).revision, 2);
  const editor = readDepartmentMap(member, id, saved.id, "editor");
  assert.deepEqual(editor.map, expected);
  assert.equal(editor.sources.find((source) => source.id === active)?.name, "Obligation finder");
  assert.throws(send, /changed/);
  setDomainMember(owner, id, member.id, null);
  assert.throws(send, /unavailable/);
  assert.equal(provider.mock.callCount(), 3);
});
