import { ChevronRight, FileText, GitCompareArrows, Link2 } from "lucide-react";
import Markdown from "react-markdown";
import { mapMarkdown, mapOrder } from "@/lib/map-markdown";
import type { DepartmentMap } from "@/lib/department-process-maps";
import { compareDepartmentMaps, type BoxField } from "@/lib/department-map-comparison";
import { mapReviewIssues } from "@/lib/department-map-review";
import type { MapDiscovery } from "@/lib/map-discovery";

type Source = { id: string; kind: string; name: string; href?: string };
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

function resourceType(kind: string, href?: string) {
  const type = kind === "Published app" ? "Request form" : kind;
  return href ? type : type + " · Reference only";
}

export function MapDiscoveryReview({ current, proposed, offered, sources, discovery, disabled, onChange }: {
  current: DepartmentMap; proposed?: DepartmentMap; offered?: DepartmentMap; sources: Source[]; discovery?: MapDiscovery;
  disabled: boolean; onChange: (stepId: string, sourceIds: string[]) => void;
}) {
  const map = proposed ?? current;
  const { references = [], observations = [], gaps = [] } = discovery ?? {};
  const order = mapOrder(map);
  const catalog = new Map(sources.map((source) => [source.id, source]));
  const original = new Map((offered ?? current).steps.map((step) => [step.id, step.sourceIds]));
  const saved = new Map(current.steps.map((step) => [step.id, step.sourceIds]));
  // A source can be accepted for one step and excluded from another. Use
  // the original order even after toggling off and on again.
  const included = new Set<Source>();
  const linked = [...order.visited].flatMap((id) => {
    const step = order.boxes.get(id)!;
    const options = [...new Set([...(original.get(id) ?? []), ...step.sourceIds])];
    const resources = options.flatMap((key) => catalog.get(key) ?? []);
    for (const source of resources) if (step.sourceIds.includes(source.id)) included.add(source);
    return resources.length ? [{ step, resources, options }] : [];
  });
  const needs = gaps.flatMap(({ stepId, need }) => {
    const step = order.boxes.get(stepId);
    if (!step) return [];
    const suggested = original.get(stepId) ?? [];
    const choice = step.sourceIds.find((id) => !suggested.includes(id));
    const options = sources.filter(({ id }) => !suggested.includes(id));
    return [{ step, need, choice, options }];
  });
  const resolved = needs.every(({ choice }) => choice);
  const activities = [...included].flatMap(({ id, name }) => {
    const labels = observations.filter(({ sourceId }) => sourceId === id).map(({ activity }) => activity);
    return labels.length ? [{ id, name, labels }] : [];
  });
  if (!linked.length && !needs.length && !references.length) return null;
  let heading = proposed ? "Linked in this preview" : "Linked resources";
  if (!linked.length) heading = "Approved maps checked";
  else if (!included.size) heading = "Choose links";
  return <section className="map-discovery" aria-label="Resource review">
    {!!needs.length && <div className="map-discovery-gaps" data-resolved={resolved}>
      <strong>{resolved ? "Selected resources" : "Possible gaps"}</strong>
      {needs.map(({ step, need, choice, options }) => <div key={step.id}>
        <p><b>{boxName(map, step.id)}</b> · {need}</p>
        {choice || (options.length > 0 && step.sourceIds.length < 5) ?
          <select aria-label={`Link a resource for ${boxName(map, step.id)}`} value={choice ?? ""} disabled={disabled}
            onChange={(event) => {
              const ids = step.sourceIds.filter((id) => id !== choice);
              onChange(step.id, event.target.value ? [...ids, event.target.value] : ids);
            }}>
            <option value="">Choose a resource…</option>
            {options.map(({ id, kind, name, href }) =>
              <option key={id} value={id}>{name} · {resourceType(kind, href)}</option>)}
          </select> :
          <small>{step.sourceIds.length >= 5 ? "This step has the maximum of five links." : "No other department resources available."}</small>}
      </div>)}
    </div>}
    {(!!linked.length || !!references.length) && <details className="process-proposal-outline">
      <summary><Link2 /><span className="map-proposal-resources">
        <strong>{heading}</strong>
        {[...included].map(({ name }) => name).join(" · ")}
      </span><ChevronRight /></summary>
      {!!linked.length && <dl>{linked.map(({ step, resources, options }) => <div key={step.id}>
        <dt>{order.numbers.get(step.id)}. {step.label}</dt>
        {resources.map(({ id, name, kind, href }) => {
          const checked = step.sourceIds.includes(id);
          const suggested = original.get(step.id)?.includes(id) && !saved.get(step.id)?.includes(id);
          const atLimit = !checked && step.sourceIds.length >= 5;
          return <dd key={id} data-selected={checked}>
            {suggested && <input type="checkbox" aria-label={`Include ${name} for ${boxName(map, step.id)}`}
              checked={checked} disabled={disabled || atLimit}
              onChange={() => onChange(step.id, options.filter((key) => key === id ? !checked : step.sourceIds.includes(key)))} />}
            <span>{href ? <a href={href} target="_blank" rel="noopener noreferrer">{name}</a> : name} · {resourceType(kind, href)}
              {atLimit ? " · Five links selected" : !checked ? " · Excluded" : suggested ? " · New link" : ""}
            </span>
          </dd>;
        })}
      </div>)}</dl>}
      {!!references.length && <p><strong>Approved maps</strong> {references.map(({ name, version }) => name + " v" + version).join(" · ")}</p>}
      {!!activities.length && <div><strong>Recurring activity</strong>
        {activities.map(({ id, name, labels }) => <p key={id}>{name} · {labels.join(", ")}</p>)}
      </div>}
    </details>}
  </section>;
}

export function ProcessMapProposal({ current, proposed, sources }: {
  current: DepartmentMap; proposed: DepartmentMap; sources: Source[];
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
