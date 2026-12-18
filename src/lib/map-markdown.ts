import { arrangeMap, mapOrder } from "./map-layout";
import { departmentMapSchema, mapNotesLimit, type DepartmentMap } from "./department-map-schema";

export const mapFileNames = ["overview.md", "diagram.md", "notes.md"] as const;
export const mapTopics = ["Scope and triggers", "Business rules", "Roles and responsibilities", "Timing and measures", "Exceptions"];
export type MapFile = typeof mapFileNames[number];

export { mapOrder };

// Labels are plain text even when the downloaded Markdown is rendered elsewhere.
function plain(value: string) {
  return value.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]<>#~!|&]/g, "\\$&");
}

function mermaid(value: string) {
  return value.replace(/\s+/g, " ").replace(/[^\p{L}\p{N} .,:?_-]/gu, (char) => `#${char.codePointAt(0)};`);
}

export function mapMarkdown(map: DepartmentMap, sources: { id: string; name: string }[]): Record<MapFile, string> {
  const { boxes, outgoing, visited, numbers } = mapOrder(map);
  const resources = new Map(sources.map(({ id, name }) => [id, name]));
  const title = `# ${plain(map.name) || "Untitled process"}`;
  const overview = [title, "", plain(map.purpose) || "Add a purpose to describe this process.", "", "## Process steps", ""];
  const diagram = [title, "", "```mermaid", "flowchart LR"];
  for (const id of visited) {
    const step = boxes.get(id)!;
    const label = step.label || "Untitled box";
    overview.push(`### ${numbers.get(id)}. ${plain(label)}`, "", `**${step.kind}**${step.owner ? " · " + plain(step.owner) : ""}`, "");
    if (step.detail) overview.push(plain(step.detail), "");
    if (step.sourceIds.length) overview.push("**Resources** · " + step.sourceIds.map((key) => plain(resources.get(key) ?? "Unavailable resource")).join(", "), "");
    for (const index of outgoing.get(id)!) {
      const edge = map.connections[index];
      overview.push(`- ${edge.label ? plain(edge.label) + " " : ""}→ ${numbers.get(edge.to)}. ${plain(boxes.get(edge.to)!.label)}`);
    }
    if (outgoing.get(id)!.length) overview.push("");
    const text = `"${mermaid(label)}"`;
    const shape = step.kind === "decision" ? `{${text}}` : step.kind === "action" ? `[${text}]` : `([${text}])`;
    diagram.push(`  s${numbers.get(id)}${shape}`);
  }
  for (const edge of map.connections) {
    diagram.push(`  s${numbers.get(edge.from)} -->${edge.label ? `|"${mermaid(edge.label)}"|` : ""} s${numbers.get(edge.to)}`);
  }
  if (!map.steps.length) overview.push("No steps yet.", "");
  if (map.questions.length) overview.push("## Open questions", "", ...map.questions.map((q) => "- " + plain(q)), "");
  // A fenced, versioned payload preserves branches, positions and notes without
  // parsing or executing diagram syntax. Never include approval or account state.
  const data = JSON.stringify(map, null, 2).replaceAll("`", "\\u0060").replaceAll("<", "\\u003c");
  diagram.push("```", "", "<details>", "<summary>Workshape map data</summary>", "", "```workshape-map-v1", data, "```", "", "</details>", "");
  return { "overview.md": overview.join("\n"), "diagram.md": diagram.join("\n"), "notes.md": map.notes ?? "" };
}

export function importMapMarkdown(input: string, filename: string): DepartmentMap {
  const text = input.replace(/\r\n?/g, "\n").trim();
  if (!text || text.includes("\0")) throw new Error("Choose a nonempty Markdown document.");
  if (/^```workshape-map/m.test(text)) {
    const match = /^```workshape-map-v1\n([\s\S]*?)\n```$/m.exec(text);
    try { if (match) return departmentMapSchema.parse(JSON.parse(match[1])); }
    catch { /* Report a single actionable error for malformed JSON or invalid maps. */ }
    throw new Error("This map has invalid or unsupported Workshape data. Export diagram.md again.");
  }
  if (text.length > mapNotesLimit) throw new Error("Use up to 16,000 characters for a Markdown outline.");
  const lines = text.split("\n");
  const heading = lines.find((line) => /^#\s+\S/.test(line))?.replace(/^#\s+/, "").trim();
  const name = heading || filename.replace(/\.md$/i, "").replace(/[-_]+/g, " ").trim();
  const items = lines.flatMap((line) => {
    const bullet = /^(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(line);
    const label = bullet?.[1].trim();
    return label ? [label] : [];
  });
  if (!items.length) throw new Error("Add a list of steps. Start each line with a dash or a number, or import a Workshape diagram.md.");
  if (items.length > 30) throw new Error("Use up to 30 list items for a process map.");
  const steps = items.map((label, index) => ({
    id: `step_${index + 1}`, label: label.slice(0, 100).padEnd(2, "…"),
    kind: !index ? "start" : index === items.length - 1 ? "end" : "action",
    owner: "", detail: "", sourceIds: [],
  }));
  return arrangeMap(departmentMapSchema.parse({
    name: name.length >= 2 ? name.slice(0, 100) : "New process", purpose: "", notes: text, steps,
    connections: steps.slice(1).map((step, index) => ({ from: steps[index].id, to: step.id, label: "" })), questions: [],
  }));
}
