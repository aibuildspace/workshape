import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { approveDepartmentMap, downloadMapFile, readDepartmentMap, saveDepartmentMap } from "../src/lib/department-process-maps";
import { departmentMapSchema, newAiDepartmentMapSchema } from "../src/lib/department-map-schema";
import { askProcessMaps, mapQuestionSources, suggestionInput, suggestProcessMap } from "../src/lib/map-assistant";
import { arrangeMap, mapOrder, placeMissingSteps } from "../src/lib/map-layout";
import { importMapMarkdown, mapFileNames, mapMarkdown } from "../src/lib/map-markdown";
import { mapDirectory } from "../src/lib/process-landscape";
import { createDomain, setDomainMember } from "../src/lib/workflow";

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
  let response: unknown = { map: proposed, reply: "Reception checks the visitor’s identity." };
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
  response = { response: { type: "revision", map: proposed, reply: "I added the photo ID check." } };
  const followUp = await suggestProcessMap(member, people.id, next, [], AbortSignal.timeout(3000));
  assert.equal(followUp.result.map?.steps[1].detail, "Verify photo ID");
  assert.deepEqual(followUp.result.map?.steps[1].position, added.position);
  const prompt = String(provider.mock.calls.at(-1)!.arguments[1]?.body);
  for (const value of [conversation.question, history[0].reply, input.description, "Verify identity", "Photo ID"]) assert.ok(prompt.includes(value));
  assert.ok(!prompt.includes("tool:unavailable") && !prompt.includes("position"));
  response = { response: { type: "advice", reply: "Reception checks photo ID.", suggestions: [] } };
  const answer = await suggestProcessMap(member, people.id, { ...next, description: "Who checks it?" }, [], AbortSignal.timeout(3000));
  assert.deepEqual(answer.result, { reply: "Reception checks photo ID.", suggestions: [], map: null });
  const suggestions = [{ title: "Name the reviewer", detail: "Clarify who signs off." },
    { title: "Explain the ID check", detail: "Name the required ID." }];
  const options = { message: "Suggest two improvements", reply: "Two steps could be clearer.", suggestions };
  const choice = suggestionInput.parse({ ...input, description: "Use the second suggestion only.",
    conversation: { history: [options], proposal: edit.result.map } });
  await assert.rejects(suggestProcessMap(member, people.id, choice, [], AbortSignal.timeout(3000)));
  response = { response: { type: "revision", map: proposed, reply: "The step now specifies photo ID." } };
  const selection = await suggestProcessMap(member, people.id, choice, [], AbortSignal.timeout(3000));
  assert.equal(selection.result.map?.steps[1].detail, "Verify photo ID");
  const sentChoice = String(provider.mock.calls.at(-1)!.arguments[1]?.body);
  assert.ok(sentChoice.includes("selectedSuggestion") && sentChoice.includes(options.reply));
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
