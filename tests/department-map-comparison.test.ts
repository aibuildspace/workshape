import assert from "node:assert/strict";
import test from "node:test";
import { compareDepartmentMaps } from "../src/lib/department-map-comparison";
import type { DepartmentMap } from "../src/lib/department-process-maps";

const current: DepartmentMap = {
  name: "Equipment review", purpose: "Check incoming requests.", questions: ["Who approves an exception?"],
  steps: [
    { id: "start", kind: "start", label: "Start", owner: "", detail: "", sourceIds: [] },
    { id: "review", kind: "action", label: "Review request", owner: "Service desk", detail: "", sourceIds: [], position: { x: 300, y: 0 } },
    { id: "done", kind: "end", label: "Complete", owner: "", detail: "", sourceIds: [] },
  ],
  connections: [{ from: "start", to: "review", label: "" }, { from: "review", to: "done", label: "Accepted" }],
};

test("proposal comparison reports box fields, rerouted links, and removed questions without editing either map", () => {
  const proposed: DepartmentMap = {
    ...current, purpose: "Check and assign requests.", questions: ["Who assigns the work?"],
    steps: [current.steps[0], { ...current.steps[1], kind: "decision", label: "Meets criteria?", owner: "Operations",
      detail: "Check the request details.", sourceIds: ["object:equipment"], position: undefined },
    { ...current.steps[2], id: "assigned", label: "Assigned" }],
    connections: [{ from: "start", to: "review", label: "Received" }, { from: "review", to: "assigned", label: "Yes" }],
  };
  const beforeSnapshots = structuredClone([current, proposed]);
  const changes = compareDepartmentMaps(current, proposed);
  assert.equal(changes.purposeChanged, true);
  assert.equal(changes.nameChanged, false);
  assert.equal(changes.boxOrderChanged, false);
  assert.deepEqual(changes.boxes.added.map((box) => box.id), ["assigned"]);
  assert.deepEqual(changes.boxes.removed.map((box) => box.id), ["done"]);
  assert.deepEqual(changes.boxes.changed.map(({ after, fields }) => [after.id, fields]),
    [["review", ["label", "kind", "owner", "detail", "sourceIds", "position"]]]);
  assert.deepEqual(changes.links.added, [proposed.connections[1]]);
  assert.deepEqual(changes.links.removed, [current.connections[1]]);
  assert.deepEqual(changes.links.changed, [{ before: current.connections[0], after: proposed.connections[0] }]);
  assert.deepEqual(changes.removedQuestions, current.questions);
  assert.deepEqual([current, proposed], beforeSnapshots);
});

test("parallel links preserve exact matches before comparing remaining conditions", () => {
  const base = { from: "review", to: "done" };
  const connections = ["Approved", "Expired", "Rejected"].map((label) => ({ ...base, label }));
  const before = { ...current, connections };
  const proposed = { ...before, connections: ["Approved", "Confirmed", "Returned"].map((label) => ({ ...base, label })) };
  const changes = compareDepartmentMaps(before, proposed);
  assert.deepEqual(changes.links.changed, []);
  assert.deepEqual(changes.links.removed, connections.slice(1));
  assert.deepEqual(changes.links.added, proposed.connections.slice(1));

  const oneChange = { ...before, connections: [connections[1], proposed.connections[1], connections[0]] };
  assert.deepEqual(compareDepartmentMaps(before, oneChange).links,
    { added: [], removed: [], changed: [{ before: connections[2], after: proposed.connections[1] }] });
});

test("proposal comparison distinguishes unchanged content, reordering, and a new map", () => {
  const identical = compareDepartmentMaps(current, structuredClone(current));
  assert.deepEqual(identical.boxes, { added: [], removed: [], changed: [] });
  assert.deepEqual(identical.links, { added: [], removed: [], changed: [] });
  assert.equal(identical.questionsChanged, false);
  assert.equal(identical.linkOrderChanged, false);

  const before = { ...current, questions: [...current.questions, "Who closes the request?"] };
  const reordered = compareDepartmentMaps(before, { ...before, steps: before.steps.toReversed(),
    connections: before.connections.toReversed(), questions: before.questions.toReversed() });
  assert.equal(reordered.boxOrderChanged, true);
  assert.equal(reordered.linkOrderChanged, true);
  assert.equal(reordered.questionOrderChanged, true);
  assert.deepEqual(reordered.removedQuestions, []);

  const blank = { name: "New process", purpose: "", steps: [], connections: [], questions: [] };
  const newMap = compareDepartmentMaps(blank, current);
  assert.deepEqual(newMap.boxes.added, current.steps);
  assert.deepEqual(newMap.links.added, current.connections);
  assert.equal(newMap.boxOrderChanged, false);
});
