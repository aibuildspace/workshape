import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileToolCatalog } from "../src/lib/tool-manifest-compiler";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(root, "src/generated/tool-catalog.json");
try {
  const mode = process.argv[2];
  if (!["--write", "--check"].includes(mode) || process.argv.length !== 3)
    throw new Error("Use --write or --check.");
  const catalog = compileToolCatalog(root);
  const compiled = `${JSON.stringify(catalog, null, 2)}\n`;
  if (mode === "--write") {
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, compiled);
    console.log(`Generated ${catalog.tools.length} tool manifests and ${catalog.bundles.length} bundle.`);
  } else {
    let current = "";
    try { current = readFileSync(destination, "utf8"); } catch { /* Report missing and stale artifacts alike. */ }
    if (current !== compiled) throw new Error("Compiled tool manifest is stale. Run npm run tools:generate and review the diff.");
    console.log(`Validated ${catalog.tools.length} tool manifests and ${catalog.bundles.length} bundle.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Tool manifest validation failed.");
  process.exitCode = 1;
}
