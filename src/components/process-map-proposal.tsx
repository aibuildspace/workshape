import { ChevronRight, FileText, GitCompareArrows } from "lucide-react";
import Markdown from "react-markdown";
import { mapMarkdown, mapOrder } from "@/lib/map-markdown";
import type { DepartmentMap } from "@/lib/department-process-maps";
import { compareDepartmentMaps, type BoxField } from "@/lib/department-map-comparison";
import { mapReviewIssues } from "@/lib/department-map-review";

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
  return map.steps.filter((box) => box.label === label).length > 1 ? `${label} (step ${mapOrder(map).numbers.get(id)})` : label;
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

export function ProcessMapProposal({ current, proposed, sources }: {
  current: DepartmentMap; proposed: DepartmentMap; sources: { id: string; kind: string; name: string }[];
}) {
  const changes = compareDepartmentMaps(current, proposed);
  const { boxes, links } = changes;
  const boxCount = boxes.added.length + boxes.changed.length + boxes.removed.length;
  const linkCount = links.added.length + links.changed.length + links.removed.length;
  const processDetails: ValueChange[] = [];
  if (changes.nameChanged) processDetails.push({ field: "Process name", before: current.name, after: proposed.name });
  if (changes.purposeChanged) processDetails.push({ field: "Purpose", before: current.purpose, after: proposed.purpose });
  if (changes.notesChanged) processDetails.push({ field: "notes.md", before: current.notes ?? "", after: proposed.notes ?? "" });
  const sourceNames = new Map(sources.map(({ id, kind, name }) => [id, `${kind} · ${name}`]));

  function fieldValue(box: Box, field: BoxField) {
    if (field === "sourceIds") return box.sourceIds.map((id) => sourceNames.get(id) ?? "Unavailable resource").join(", ");
    if (field === "position") return box.position ? `${box.position.x}, ${box.position.y}` : "Automatic";
    return box[field];
  }

  const issues = mapReviewIssues(proposed);
  const pathReview = issues.length > 0 && <section className="map-proposal-issues">
    <h4>Paths to review</h4>
    <ul>{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>
    <p>Open Review in the draft to fix these paths before approval.</p>
  </section>;
  if (!current.steps.length && !current.notes && !current.purpose && current.name === "New process") {
    // Open questions are interactive in the conversation.
    const files = mapMarkdown({ ...proposed, questions: [] }, sources);
    return <section className="process-board-proposal" aria-label="Proposed map details">
      {pathReview}
      <details className="process-proposal-outline">
        <summary><FileText />View steps and notes<ChevronRight /></summary>
        <article className="map-proposal-document">
          <Markdown skipHtml disallowedElements={["img", "a"]} unwrapDisallowed>{files["overview.md"] + "\n" + files["notes.md"]}</Markdown>
        </article>
      </details>
    </section>;
  }
  const order = mapOrder(proposed);
  const steps = [...order.visited].map((id) => order.boxes.get(id)!);
  const summary = [
    boxCount && `${boxCount} ${boxCount === 1 ? "step" : "steps"}`,
    linkCount && `${linkCount} ${linkCount === 1 ? "link" : "links"}`,
  ].filter(Boolean).join(" · ");
  return <section className="process-board-proposal" aria-label="Proposed map details">
    {pathReview}
    <details className="process-proposal-outline">
      <summary><GitCompareArrows />Review changes<small>{summary}</small><ChevronRight /></summary>
      <div className="map-change-list">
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
        {changes.questionOrderChanged && <p>The order of open questions has changed.</p>}
        {changes.removedQuestions.length > 0 && <section className="process-proposal-section"><h4>Questions removed</h4>
          <ul>{changes.removedQuestions.map((question, index) => <li key={index}>{question}</li>)}</ul></section>}
      </div>
    </details>
    <details className="process-proposal-outline"><summary><FileText />Full proposed process<ChevronRight /></summary>
      <ol>{steps.map((box) => <li key={box.id}><strong>{boxName(proposed, box.id)}</strong>
        <p className="muted process-proposal-box-meta">{box.kind}{box.owner && ` · ${box.owner}`}</p>
        {box.detail && <p>{box.detail}</p>}
        {box.sourceIds.length > 0 && <p className="muted">{fieldValue(box, "sourceIds")}</p>}</li>)}</ol>
      {proposed.connections.length > 0 && <><h4>Links</h4><ul>{proposed.connections.map((link, index) =>
        <li key={index}>{linkName(proposed, link)}{link.label && ` · ${link.label}`}</li>)}</ul></>}
    </details>
  </section>;
}
