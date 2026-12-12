import type { DepartmentMap } from "./department-process-maps";

export type MapHistory = {
  present: DepartmentMap;
  past: DepartmentMap[];
  future: DepartmentMap[];
  group: string | null;
};

export type MapHistoryAction =
  | { type: "edit"; update: DepartmentMap | ((current: DepartmentMap) => DepartmentMap); group?: string }
  | { type: "undo" | "redo" | "end-group" };

export function initialMapHistory(map: DepartmentMap): MapHistory {
  return { present: map, past: [], future: [], group: null };
}

export function changeMapHistory(history: MapHistory, action: MapHistoryAction): MapHistory {
  if (action.type === "end-group") return history.group ? { ...history, group: null } : history;
  if (action.type === "undo") {
    if (!history.past.length) return history;
    return { present: history.past[history.past.length - 1], past: history.past.slice(0, -1),
      future: [history.present, ...history.future], group: null };
  }
  if (action.type === "redo") {
    if (!history.future.length) return history;
    return { present: history.future[0], past: [...history.past, history.present].slice(-50),
      future: history.future.slice(1), group: null };
  }
  if (action.type !== "edit") return history;
  const next = typeof action.update === "function" ? action.update(history.present) : action.update;
  if (JSON.stringify(next) === JSON.stringify(history.present)) return history;
  const continuing = !!action.group && action.group === history.group;
  return { present: next, past: continuing ? history.past : [...history.past, history.present].slice(-50),
    future: [], group: action.group ?? null };
}
