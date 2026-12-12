import assert from "node:assert/strict";
import test from "node:test";
import type { DepartmentMap } from "../src/lib/department-process-maps";
import { changeMapHistory, initialMapHistory } from "../src/lib/department-map-history";

const startingMap: DepartmentMap = { name: "Leave process", purpose: "", steps: [], connections: [], questions: [] };

test("text and drag gestures undo as one edit and redo restores them", () => {
  let history = initialMapHistory(startingMap);
  history = changeMapHistory(history, { type: "edit", group: "map:name",
    update: (map) => ({ ...map, name: "Leave pro" }) });
  history = changeMapHistory(history, { type: "edit", group: "map:name",
    update: (map) => ({ ...map, name: "Leave procedure" }) });
  assert.equal(history.past.length, 1);
  history = changeMapHistory(history, { type: "end-group" });
  history = changeMapHistory(history, { type: "edit",
    update: (map) => ({ ...map, steps: [{ id: "start", kind: "start", label: "Begin", owner: "",
      detail: "", sourceIds: [], position: { x: 0, y: 0 } }] }) });
  history = changeMapHistory(history, { type: "edit", group: "drag:start",
    update: (map) => ({ ...map, steps: map.steps.map((step) => ({ ...step, position: { x: 20, y: 0 } })) }) });
  history = changeMapHistory(history, { type: "edit", group: "drag:start",
    update: (map) => ({ ...map, steps: map.steps.map((step) => ({ ...step, position: { x: 40, y: 0 } })) }) });
  assert.equal(history.past.length, 3);
  history = changeMapHistory(history, { type: "undo" });
  assert.deepEqual(history.present.steps[0].position, { x: 0, y: 0 });
  history = changeMapHistory(history, { type: "undo" });
  assert.equal(history.present.steps.length, 0);
  history = changeMapHistory(history, { type: "undo" });
  assert.equal(history.present.name, "Leave process");
  history = changeMapHistory(history, { type: "redo" });
  assert.equal(history.present.name, "Leave procedure");
  assert.equal(history.future.length, 2);
  history = changeMapHistory(history, { type: "edit", update: (map) => ({ ...map, purpose: "New path" }) });
  assert.equal(history.future.length, 0);
});
