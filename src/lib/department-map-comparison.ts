import type { DepartmentMap } from "./department-process-maps";

type Box = DepartmentMap["steps"][number];
type Link = DepartmentMap["connections"][number];
type Change<T> = { before: T; after: T };

const boxFields = ["label", "kind", "owner", "detail", "sourceIds", "position"] as const;
export type BoxField = typeof boxFields[number];

function equalItems<T>(before: readonly T[], after: readonly T[]) {
  return before.length === after.length && before.every((item, index) => item === after[index]);
}

function changedBoxFields(before: Box, after: Box): BoxField[] {
  return boxFields.filter((field) => {
    if (field === "sourceIds") return !equalItems(before.sourceIds, after.sourceIds);
    if (field === "position") return before.position?.x !== after.position?.x || before.position?.y !== after.position?.y;
    return before[field] !== after[field];
  });
}

function compareLinks(current: Link[], proposed: Link[]) {
  const pairs = new Map<string, { before: Link[]; after: Link[] }>();
  for (const [version, links] of [["before", current], ["after", proposed]] as const) {
    for (const link of links) {
      const key = `${link.from}:${link.to}`;
      const pair = pairs.get(key) ?? { before: [], after: [] };
      pair[version].push(link);
      pairs.set(key, pair);
    }
  }

  const added: Link[] = [];
  const removed: Link[] = [];
  const changed: Change<Link>[] = [];
  for (const pair of pairs.values()) {
    const unmatchedBefore = pair.before.filter((link) => {
      const index = pair.after.findIndex((candidate) => candidate.label === link.label);
      if (index === -1) return true;
      pair.after.splice(index, 1);
      return false;
    });
    // Pair a condition change only when there is one remaining link on each side.
    if (unmatchedBefore.length === 1 && pair.after.length === 1) {
      changed.push({ before: unmatchedBefore[0], after: pair.after[0] });
    } else {
      removed.push(...unmatchedBefore);
      added.push(...pair.after);
    }
  }
  return { added, changed, removed };
}

export function compareDepartmentMaps(current: DepartmentMap, proposed: DepartmentMap) {
  const beforeById = new Map(current.steps.map((step) => [step.id, step]));
  const afterById = new Map(proposed.steps.map((step) => [step.id, step]));
  const boxes = { added: [] as Box[], changed: [] as (Change<Box> & { fields: BoxField[] })[],
    removed: current.steps.filter((step) => !afterById.has(step.id)) };
  for (const step of proposed.steps) {
    const before = beforeById.get(step.id);
    if (!before) boxes.added.push(step);
    else {
      const fields = changedBoxFields(before, step);
      if (fields.length) boxes.changed.push({ before, after: step, fields });
    }
  }

  const currentOrder = current.steps.filter(({ id }) => afterById.has(id)).map(({ id }) => id);
  const proposedOrder = proposed.steps.filter(({ id }) => beforeById.has(id)).map(({ id }) => id);
  const remainingQuestions = [...proposed.questions];
  const removedQuestions = current.questions.filter((question) => {
    const index = remainingQuestions.indexOf(question);
    if (index === -1) return true;
    remainingQuestions.splice(index, 1);
    return false;
  });
  const links = compareLinks(current.connections, proposed.connections);
  const sameLinks = !links.added.length && !links.changed.length && !links.removed.length;
  const questionsChanged = !equalItems(current.questions, proposed.questions);
  const nameChanged = current.name !== proposed.name;
  const purposeChanged = current.purpose !== proposed.purpose;
  const notesChanged = (current.notes ?? "") !== (proposed.notes ?? "");
  const boxOrderChanged = !equalItems(currentOrder, proposedOrder);
  const linkOrderChanged = sameLinks && current.connections.some((link, index) => {
    const next = proposed.connections[index];
    return link.from !== next.from || link.to !== next.to || link.label !== next.label;
  });

  return {
    nameChanged, purposeChanged, notesChanged, boxOrderChanged, linkOrderChanged, questionsChanged,
    hasChanges: nameChanged || purposeChanged || notesChanged || questionsChanged || boxOrderChanged || linkOrderChanged ||
      !sameLinks || !!(boxes.added.length || boxes.changed.length || boxes.removed.length),
    questionOrderChanged: questionsChanged && !removedQuestions.length && !remainingQuestions.length,
    removedQuestions,
    boxes,
    links,
  };
}
