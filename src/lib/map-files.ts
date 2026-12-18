import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { db } from "./db";
import { mapFileNames, mapMarkdown } from "./map-markdown";
import type { DepartmentMap } from "./department-map-schema";

// Called under the map writer lock. The server never reads back these copies.
// Only the server-generated ID and fixed filenames participate in paths.
export function writeMapFiles(mapId: string, map: DepartmentMap, sources: { id: string; name: string }[]) {
  const location = db().location();
  if (!location) return;
  if (!/^[a-f0-9-]{36}$/i.test(mapId)) throw new Error("Invalid map ID");
  const directory = join(/* turbopackIgnore: true */ location + ".maps", mapId);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const staging = mkdtempSync(join(directory, ".draft-"));
  try {
    const contents = mapMarkdown(map, sources);
    for (const name of mapFileNames) writeFileSync(join(staging, name), contents[name], { mode: 0o600, flag: "wx" });
    for (const name of mapFileNames) renameSync(join(staging, name), join(directory, name));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
