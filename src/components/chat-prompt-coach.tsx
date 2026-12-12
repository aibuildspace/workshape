"use client";

import { useEffect, useRef, useState } from "react";
import type { PromptCoaching } from "@/lib/ai-prompt-coaching";

const promptDetails = {
  outcome: "Requested outcome", reviewer: "Main reviewer", exception: "Exception path",
} as const;
const statuses = {
  provided: "Provided", open: "Open decision", missing: "Missing", not_applicable: "Not applicable",
} as const;

export function ChatPromptCoach({ draft, apply }: { draft: string; apply: (value: string) => void }) {
  const [result, setResult] = useState<PromptCoaching>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => () => request.current?.abort(), []);

  async function check(rewrite: boolean) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/home-chat/coach", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft, rewrite }), signal: controller.signal,
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) setError(data.error ?? "Could not check this prompt.");
      else {
        setResult(data);
        if (rewrite && data.details && !data.rewrite) setError("No useful revision was found. You can edit or send this prompt.");
      }
    } catch {
      if (!controller.signal.aborted) setError("Could not check this prompt. You can keep editing or send it.");
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  const details = result?.details;
  const revisedDraft = result?.rewrite;
  const settled = details && Object.values(details).filter((status) => status === "provided" || status === "not_applicable").length;
  return <div className="ai-chat-coaching">
    {!result && <button className="trace-control" type="button" onClick={() => void check(false)}
      disabled={pending}>Check my prompt</button>}
    {pending && <p role="status">Checking your prompt…</p>}
    {error && <p role="status">{error}</p>}
    {result && (details ? <>
      <p role="status"><strong>Draft details settled {settled}/3</strong></p>
      <ul>{(Object.keys(details) as (keyof typeof promptDetails)[]).map((key) =>
        <li key={key}>{promptDetails[key]} · {statuses[details[key]]}</li>)}</ul>
      {revisedDraft ? <>
        <p className="ai-coach-suggestion">{revisedDraft}</p>
        <button className="trace-control" type="button" onClick={() => apply(revisedDraft)}>Use suggestion</button>
      </> : <button className="trace-control" type="button" disabled={pending}
        onClick={() => void check(true)}>Suggest a rewrite</button>}
    </> : <p role="status">Prompt coaching is available for new app drafts.</p>)}
  </div>;
}
