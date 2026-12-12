import Link from "next/link";
import type { Actor } from "@/lib/accounts";
import type { ChatBenchmark } from "@/lib/ai-chat-benchmark";
import { benchmarkVersionOptions, followUpExperiment } from "@/lib/ai-chat-experiments";
import { chatPromptPilotSettings } from "@/lib/ai-chat-prompt-pilot";
import type { RegressionReview } from "@/lib/ai-chat-regression-review";
import { ChatPromptPilotForm } from "./chat-prompt-pilot-form";
import { date } from "./display";
import { regressionRunHref } from "./regression-run-history";

export function ChatPromptPilotPanel({ actor, run, review }: {
  actor: Actor; run: ChatBenchmark | null; review?: RegressionReview;
}) {
  if (actor.role !== "function_owner") return null;
  const pilot = chatPromptPilotSettings(actor, run, review);
  const approvedHere = pilot.active && pilot.approvedRunId === run?.id;
  return <section className="ai-regression-review" id="chat-prompt-pilot" aria-labelledby="chat-prompt-pilot-title">
    <header><h3 id="chat-prompt-pilot-title">Prompt pilot</h3></header>
    <p className="muted">{pilot.active ? `Your chat uses ${followUpExperiment.label}.` : pilot.canStop
      ? "The recorded approval no longer matches the current review, fixtures, prompt, or model routing. Your chat uses the standard prompt."
      : "Your chat uses the standard prompt."}</p>
    {pilot.active && pilot.approvedRunId && !approvedHere && <Link className="text-link"
      href={regressionRunHref(pilot.approvedRunId, undefined, "chat-prompt-pilot")}>Open approved run</Link>}
    {(pilot.active || run && benchmarkVersionOptions(run.suiteVersion).experiment) && <details>
      <summary>Candidate instruction</summary>
      <p className="field-hint">{followUpExperiment.instruction}</p>
    </details>}
    {pilot.canStop && <ChatPromptPilotForm currentEventId={pilot.currentId} />}
    {!approvedHere && (pilot.blocker ? <p className="field-hint">{pilot.blocker}</p> : run && review ?
      <ChatPromptPilotForm key={run.id} currentEventId={pilot.currentId} approval={{ runId: run.id, reviewId: review.id }} />
      : <p className="field-hint">Run {followUpExperiment.label} with Live chat routing and review the results to qualify it for your chat.</p>)}
    {pilot.history.length > 0 && <details>
      <summary>Recent pilot decisions</summary>
      <ul>{pilot.history.map(({ id, runId, candidateVersion, createdAt }) => <li key={id}>
        <time dateTime={createdAt}>{date(createdAt)}</time>{" · "}
        {runId ? <Link className="text-link" href={regressionRunHref(runId, undefined, "chat-prompt-pilot")}>
          {candidateVersion} approved</Link> : "Standard chat restored"}
      </li>)}</ul>
    </details>}
  </section>;
}
