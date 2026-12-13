import compiled from "../generated/tool-catalog.json" with { type: "json" };
import { financeBundleSchema, lifecycleDefaultsSchema, recruitmentToolManifestSchema, validateToolManifest } from "./tool-manifest-schema";
import type { LibraryToolId } from "./tool-adapters";

// Validated static data is safe to import from both server and client components.
export const toolManifestEntries = compiled.tools.map((entry) => ({ ...entry, manifest: validateToolManifest(entry.manifest) }));
export const toolManifests = toolManifestEntries.map(({ manifest }) => manifest);
export const toolBundles = compiled.bundles.map((entry) => ({ ...entry, manifest: financeBundleSchema.parse(entry.manifest) }));
export function toolManifest(id: string) { return toolManifests.find((item) => item.id === id) ?? null; }
export function toolManifestDigest(id: string) { return toolManifestEntries.find(({ manifest }) => manifest.id === id)?.digest ?? null; }
const libraryTools = toolManifests.filter((tool) => tool.id !== "recruitment");
export function libraryToolManifest(id: LibraryToolId) { return libraryTools.find((tool) => tool.id === id)!; }

export const recruitmentToolManifest = recruitmentToolManifestSchema.parse(toolManifest("recruitment"));
export const recruitmentToolManifestDigest = toolManifestDigest("recruitment")!;
export const lifecycleToolManifest = libraryToolManifest("employee-lifecycle");
export const lifecycleToolDefaults = lifecycleDefaultsSchema.parse(lifecycleToolManifest.defaults);

type InstallationManifest = { id: string; version: number; digest: string; name: string; description: string; suggestedDepartment: string;
  toolIds: string[]; objectIds: string[]; toolNames: string; objectNames: string };
export function installationManifest(id: string): InstallationManifest | null {
  const bundle = toolBundles.find(({ manifest }) => manifest.id === id);
  if (bundle) return { id: bundle.manifest.id, version: bundle.manifest.version, digest: bundle.digest,
    name: bundle.manifest.name, description: bundle.manifest.description, suggestedDepartment: bundle.manifest.suggested_department,
    toolIds: [...bundle.manifest.tool_ids], objectIds: [...bundle.manifest.object_ids],
    toolNames: bundle.manifest.tool_names, objectNames: bundle.manifest.object_names };
  const entry = toolManifestEntries.find(({ manifest }) => manifest.id === id);
  if (!entry?.manifest.template) return null;
  const { manifest, digest } = entry;
  return { id: manifest.id, version: manifest.version, digest, name: manifest.name,
    description: manifest.template!.description, suggestedDepartment: manifest.template!.suggested_department,
    toolIds: [manifest.id], objectIds: Object.values(manifest.objects).map(({ id }) => id), toolNames: manifest.name,
    objectNames: Object.values(manifest.objects).map(({ name }) => name).join(", ") };
}
