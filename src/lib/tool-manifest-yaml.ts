import { parseDocument } from "yaml";
import { financeBundleSchema, validateToolManifest } from "./tool-manifest-schema";

export function parseManifestYaml(source: string) {
  if (Buffer.byteLength(source) > 60_000) throw new Error("Tool YAML must be under 60 KB.");
  const document = parseDocument(source, { strict: true, uniqueKeys: true });
  if (document.errors.length || document.warnings.length)
    throw new Error(`Invalid tool YAML: ${document.errors[0]?.message ?? document.warnings[0]?.message}`);
  let raw: unknown;
  try { raw = document.toJS({ maxAliasCount: 0 }); }
  catch { throw new Error("Tool YAML aliases are not supported."); }
  return raw;
}

export function parseToolManifest(source: string) { return validateToolManifest(parseManifestYaml(source)); }
export function parseToolBundle(source: string) {
  const parsed = financeBundleSchema.safeParse(parseManifestYaml(source));
  if (!parsed.success) throw new Error(`Invalid tool bundle: ${parsed.error.issues[0].message}`);
  return parsed.data;
}
