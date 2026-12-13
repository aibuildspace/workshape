import { installationManifest, toolManifests } from "@/lib/tool-manifests";

const distinct = (values: string[]) => [...new Set(values)].join(", ");
export function ToolManifestSummary({ toolId }: { toolId: string }) {
  const bundle = installationManifest(toolId);
  if (!bundle) return null;
  const tools = toolManifests.filter(({ id }) => bundle.toolIds.includes(id));
  const imports = tools.flatMap(({ imports }) => Object.entries(imports).map(([id, input]) => "extensions" in input ? input.extensions.join(", ") : id.toUpperCase()));
  const access = tools.map((tool) => tool.id === "recruitment" ?
    "Hiring managers review assigned candidates. Recruiters record the next stage. The function owner publishes public pages. Team access is assigned separately." : tool.access_summary);
  return <details className="tool-manifest-summary">
    <summary>Bundle definition · v{bundle.version}</summary>
    <dl>
      {tools.length > 1 && <><dt>Included tools</dt><dd>{tools.map(({ name, version }) => `${name} · v${version}`).join(", ")}</dd></>}
      <dt>Shared objects</dt><dd>{bundle.objectNames}</dd>
      <dt>Roles</dt><dd>{distinct(tools.flatMap(({ roles }) => Object.values(roles).map(({ name }) => name)))}</dd>
      <dt>Forms</dt><dd>{distinct(tools.flatMap(({ forms }) => Object.values(forms).map(({ title }) => title)))}</dd>
      <dt>Pages</dt><dd>{distinct(tools.flatMap(({ views }) => Object.values(views).map(({ title }) => title)))}</dd>
      {imports.length > 0 && <><dt>File formats</dt><dd>{distinct(imports)}</dd></>}
      <dt>AI skills</dt><dd>{distinct(tools.flatMap(({ skills }) => Object.values(skills).map(({ name }) => name))) || "No AI skill"}</dd>
    </dl>
    {tools.map((tool) => <p className="muted" key={tool.id}>{tool.id === "recruitment" ?
      `Candidate stages: ${Object.values(tool.workflow.stages).join(", ")}.` : tool.workflow.summary}</p>)}
    {[...new Set(access)].map((summary) => <p className="muted" key={summary}>{summary}</p>)}
  </details>;
}
