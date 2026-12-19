import type { MapDiscovery } from "@/lib/map-discovery";
import type { DepartmentMap } from "@/lib/department-map-schema";
import type { MapSuggestionInput } from "@/lib/map-assistant";

export type MapSuggestion = { description: string; map: DepartmentMap; discovery?: MapDiscovery; reply: string; filenames: string[] };

export function requestMapSuggestion(actorId: string, domainId: string,
  input: MapSuggestionInput, files: File[], signal?: AbortSignal) {
  const message = JSON.stringify(input);
  const path = `/api/department-map/${domainId}/suggest`;
  if (!files.length) return fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json", "x-workshape-chat-actor": actorId }, body: message, signal,
  });
  const form = new FormData();
  form.set("message", message);
  for (const file of files) form.append("file", file);
  return fetch(path, { method: "POST", headers: { "x-workshape-chat-actor": actorId }, body: form, signal });
}

export function MapAttachments({ files, pending, onChange }: {
  files: File[]; pending: boolean; onChange: (value: File[]) => void;
}) {
  if (!files.length) return null;
  return <ul className="ai-chat-file-queue" aria-label="Files to map">
    {files.map((file, index) => <li key={index}><span>{file.name}</span>
      <button type="button" disabled={pending} aria-label={`Remove ${file.name}`}
        onClick={() => onChange(files.filter((_, i) => i !== index))}>×</button></li>)}
  </ul>;
}
