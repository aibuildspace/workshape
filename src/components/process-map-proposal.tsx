import { useEffect, useRef } from "react";
import type { DepartmentMap } from "@/lib/department-process-maps";
import { compareDepartmentMaps, type BoxField } from "@/lib/department-map-comparison";

type Box = DepartmentMap["steps"][number];
type Link = DepartmentMap["connections"][number];
type ValueChange = { field: string; before: string; after: string };

const fieldName: Record<BoxField, string> = {
  label: "Box label", kind: "Type", owner: "Owner or team", detail: "Description",
  sourceIds: "Linked resources", position: "Canvas position",
};

function boxName(map: DepartmentMap, id: string) {
  const index = map.steps.findIndex((box) => box.id === id);
  const label = map.steps[index]?.label || "Untitled box";
  return map.steps.filter((box) => box.label === label).length > 1 ? `${label} (box ${index + 1})` : label;
}

function linkName(map: DepartmentMap, link: Link) {
  return `${boxName(map, link.from)} → ${boxName(map, link.to)}`;
}

function ChangedValues({ values }: { values: ValueChange[] }) {
  return <dl className="process-proposal-values">{values.map(({ field, before, after }) =>
    <div key={field}><dt>{field}</dt><dd>
      <div><strong>Current</strong><span>{before || "None"}</span></div>
      <div><strong>Proposed</strong><span>{after || "None"}</span></div>
    </dd></div>)}</dl>;
}

export function ProcessMapProposal({ current, proposed, sources, onApply, onDismiss }: {
  current: DepartmentMap; proposed: DepartmentMap; sources: { id: string; kind: string; name: string }[];
  onApply: () => void; onDismiss: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const active = document.activeElement;
    const title = heading.current;
    if (active === document.body || title?.closest(".process-board-overlay")?.contains(active)) title?.focus();
  }, []);
  const changes = compareDepartmentMaps(current, proposed);
  const { boxes, links } = changes;
  const boxCount = boxes.added.length + boxes.changed.length + boxes.removed.length;
  const linkCount = links.added.length + links.changed.length + links.removed.length;
  const processDetails: ValueChange[] = [];
  if (changes.nameChanged) processDetails.push({ field: "Process name", before: current.name, after: proposed.name });
  if (changes.purposeChanged) processDetails.push({ field: "Purpose", before: current.purpose, after: proposed.purpose });
  const canApply = Boolean(processDetails.length || changes.boxOrderChanged || changes.linkOrderChanged ||
    boxCount || linkCount || changes.questionsChanged);
  const sourceNames = new Map(sources.map(({ id, kind, name }) => [id, `${kind} · ${name}`]));

  function fieldValue(box: Box, field: BoxField) {
    if (field === "sourceIds") return box.sourceIds.map((id) => sourceNames.get(id) ?? "Unavailable resource").join(", ");
    if (field === "position") return box.position ? `${box.position.x}, ${box.position.y}` : "Automatic";
    return box[field];
  }

  return <section className="process-board-proposal" aria-label="AI proposal">
    <h3 ref={heading} tabIndex={-1}>AI proposal</h3>
    {!canApply && <p className="muted">The proposal matches the current draft.</p>}
    {processDetails.length > 0 && <ChangedValues values={processDetails} />}
    {changes.boxOrderChanged && <p>The proposed process changes the box order.</p>}
    {changes.linkOrderChanged && <p>The proposed process lists the links in a different order.</p>}
    {boxCount > 0 && <section className="process-proposal-section" aria-label="Box changes"><h4>Box changes</h4><ul>
      {boxes.added.map((box) => <li key={box.id}><p><strong>Add</strong> {boxName(proposed, box.id)}</p>
        <p className="muted process-proposal-box-meta">{box.kind}{box.owner && ` · ${box.owner}`}</p></li>)}
      {boxes.changed.map(({ before, after, fields }) => <li key={before.id}>
        <p><strong>Change</strong> {boxName(current, before.id)}</p>
        <ChangedValues values={fields.map((field) => ({ field: fieldName[field], before: fieldValue(before, field), after: fieldValue(after, field) }))} />
      </li>)}
      {boxes.removed.map((box) => <li key={box.id}><p><strong>Remove</strong> {boxName(current, box.id)}</p></li>)}
    </ul></section>}
    {linkCount > 0 && <section className="process-proposal-section" aria-label="Link changes"><h4>Link changes</h4><ul>
      {links.added.map((link, index) => <li key={`added:${index}`}><p><strong>Add</strong> {linkName(proposed, link)}</p>
        {link.label && <p className="muted">{link.label}</p>}</li>)}
      {links.changed.map(({ before, after }, index) => <li key={`changed:${index}`}><p><strong>Change</strong> {linkName(proposed, after)}</p>
        <ChangedValues values={[{ field: "Condition or handoff", before: before.label, after: after.label }]} /></li>)}
      {links.removed.map((link, index) => <li key={`removed:${index}`}><p><strong>Remove</strong> {linkName(current, link)}</p>
        {link.label && <p className="muted">{link.label}</p>}</li>)}
    </ul></section>}
    {proposed.questions.length > 0 && <section className="process-proposal-section"><h4>Unresolved questions</h4>
      {changes.questionOrderChanged && <p className="muted">The proposed process lists the questions in a different order.</p>}
      <ul>{proposed.questions.map((question, index) => <li key={index}>{question}</li>)}</ul></section>}
    {changes.removedQuestions.length > 0 && <section className="process-proposal-section"><h4>Questions removed</h4>
      <ul>{changes.removedQuestions.map((question, index) => <li key={index}>{question}</li>)}</ul></section>}
    <details className="process-proposal-outline"><summary>Full proposed process</summary>
      <ol>{proposed.steps.map((box) => <li key={box.id}><strong>{boxName(proposed, box.id)}</strong>
        <p className="muted process-proposal-box-meta">{box.kind}{box.owner && ` · ${box.owner}`}</p>
        {box.detail && <p>{box.detail}</p>}
        {box.sourceIds.length > 0 && <p className="muted">{fieldValue(box, "sourceIds")}</p>}</li>)}</ol>
      {proposed.connections.length > 0 && <><h4>Links</h4><ul>{proposed.connections.map((link, index) =>
        <li key={index}>{linkName(proposed, link)}{link.label && ` · ${link.label}`}</li>)}</ul></>}
    </details>
    <div className="button-group">
      {canApply && <button type="button" className="button button-primary" onClick={onApply}>Apply to draft</button>}
      <button type="button" className="button button-secondary" onClick={onDismiss}>Dismiss proposal</button>
    </div>
  </section>;
}
