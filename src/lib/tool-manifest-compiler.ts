import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { libraryToolIds } from "./tool-adapters";
import { parseManifestYaml, parseToolBundle, parseToolManifest } from "./tool-manifest-yaml";

export function manifestDigest(value: unknown) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }

export function compileToolCatalog(root: string) {
  const ids: readonly string[] = ["recruitment", ...libraryToolIds];
  for (const directory of readdirSync(resolve(root, "tools"), { withFileTypes: true })) {
    if (!directory.isDirectory()) continue;
    if ((!ids.includes(directory.name) && existsSync(resolve(root, "tools", directory.name, "tool.yaml"))) ||
      (directory.name !== "finance-suite" && existsSync(resolve(root, "tools", directory.name, "bundle.yaml"))))
      throw new Error(`Unsupported tool manifest directory: ${directory.name}.`);
  }
  const tools = ids.map((id) => {
    const source = `tools/${id}/tool.yaml`;
    const manifest = parseToolManifest(readFileSync(resolve(root, source), "utf8"));
    if (manifest.id !== id) throw new Error(`Manifest ID does not match ${source}.`);
    return { source, digest: manifestDigest(manifest), manifest };
  });
  const sharedObjects = new Map<string, string>();
  const dbt = z.object({ models: z.array(z.object({ name: z.string() })) }).parse(
    parseManifestYaml(readFileSync(resolve(root, "dbt/models/schema.yml"), "utf8")));
  const modelNames = new Set(dbt.models.map(({ name }) => name));
  for (const { manifest } of tools) {
    for (const object of Object.values(manifest.objects)) {
      const encoded = JSON.stringify(object);
      if (sharedObjects.has(object.id) && sharedObjects.get(object.id) !== encoded)
        throw new Error(`Shared object ${object.id} has conflicting definitions.`);
      sharedObjects.set(object.id, encoded);
    }
    for (const model of manifest.table_bindings.dbt_models) {
      if (!modelNames.has(model) || !existsSync(resolve(root, "dbt/models", `${model}.sql`)))
        throw new Error(`Tool ${manifest.id} references missing dbt model ${model}.`);
    }
  }
  const source = "tools/finance-suite/bundle.yaml";
  const manifest = parseToolBundle(readFileSync(resolve(root, source), "utf8"));
  const linked = manifest.tool_ids.map((id) => tools.find(({ manifest }) => manifest.id === id)!);
  const objects = new Set(linked.flatMap(({ manifest }) => Object.values(manifest.objects).map(({ id }) => id)));
  if (objects.size !== manifest.object_ids.length || manifest.object_ids.some((id) => !objects.has(id)))
    throw new Error("Finance bundle objects do not match its tools.");
  const digest = manifestDigest({ manifest, tools: linked.map(({ manifest, digest }) => ({ id: manifest.id, digest })) });
  return { tools, bundles: [{ source, digest, manifest }] };
}
