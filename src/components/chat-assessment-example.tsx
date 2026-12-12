"use client";

import { useState } from "react";
import type { ChatAssessmentExample as Example } from "@/lib/ai-chat-example";
import { ChatAssessmentScore } from "./chat-assessment-score";

export function ChatAssessmentExample() {
  const [example, setExample] = useState<Example>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/home-chat/assessment-example", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      const data = await response.json();
      if (!response.ok) setError(data.error ?? "Could not assess the example.");
      else setExample(data);
    } catch {
      setError("Could not assess the example.");
    } finally {
      setPending(false);
    }
  }

  return <details className="ai-chat-assessment-example">
    <summary>Try a fictional answer score</summary>
    <p>Send a built-in example to Jev for a task-fit score.</p>
    <button type="button" className="trace-control" onClick={() => void run()} disabled={pending}>
      {pending ? "Assessing example…" : example ? "Assess again" : "Assess example"}
    </button>
    {error && <p role="alert">{error}</p>}
    {example && <dl>
      <div><dt>Jev assessment</dt><dd>
        {example.score === null ? <span role="status">{example.status === "unavailable" ? "Assessment unavailable." :
          "Not assessed. Jev did not reach a clear rubric level."}</span> :
          <ChatAssessmentScore score={example.score} title="AI task fit" label="AI task fit" reason={example.reason} calibrated={example.calibrated} />}
      </dd></div>
      <div><dt>Example question</dt><dd>{example.prompt}</dd></div>
      <div><dt>Example reply</dt><dd>{example.reply}
        {example.choices?.length ? <ul>{example.choices.map((choice) => <li key={choice}>{choice}</li>)}</ul> : null}
      </dd></div>
    </dl>}
  </details>;
}
