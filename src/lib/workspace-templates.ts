import { workspaceTemplateIds } from "./tool-adapters";
import { installationManifest } from "./tool-manifests";

// Installable templates are projections of the versioned tool/bundle definitions.
export const workspaceTemplates = workspaceTemplateIds.map((id) => {
  const manifest = installationManifest(id)!;
  return { id, title: manifest.name, description: manifest.description,
    toolId: manifest.toolIds[0], objectId: manifest.objectIds[0],
    toolIds: manifest.toolIds, objectIds: manifest.objectIds, toolNames: manifest.toolNames,
    objectNames: manifest.objectNames, suggestedModuleName: manifest.suggestedDepartment };
});
export type WorkspaceTemplateId = typeof workspaceTemplateIds[number];
export function workspaceTemplate(id: string) { return workspaceTemplates.find((item) => item.id === id); }
