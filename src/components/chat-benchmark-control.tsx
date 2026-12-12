"use client";

import { useActionState, useState } from "react";
import { compareChatGuidance } from "../../app/ai-activity/actions";
import { aiReviewReasons, chatGuidance, type AppDraftGuidance } from "@/lib/ai-activity-types";
import type { ChatBenchmarkTarget } from "@/lib/ai-chat-benchmark";
import type { ChatEvaluationCaseRef } from "@/lib/ai-chat-evaluation-case";
import { followUpExperiment, type ChatBenchmarkOptions } from "@/lib/ai-chat-experiments";

export function ChatBenchmarkControl({ suggested, proposed, available, calls, target, judgeAvailable, regressionOptions, initialOptions }: {
  suggested: AppDraftGuidance;
  proposed?: AppDraftGuidance;
  available: boolean;
  calls: number;
  target: ChatBenchmarkTarget;
  judgeAvailable?: boolean;
  initialOptions?: ChatBenchmarkOptions;
  regressionOptions?: { cases: ChatEvaluationCaseRef[]; limit: number };
}) {
  const [guidance, setGuidance] = useState(suggested);
  const [routing, setRouting] = useState(initialOptions?.routing ?? "default");
  const [experiment, setExperiment] = useState(initialOptions?.experiment ?? "");
  const [state, action, pending] = useActionState(compareChatGuidance, {});
  const regression = "regressionCaseIds" in target;
  const [selectedCases, setSelectedCases] = useState(() =>
    regression ? target.regressionCaseIds.filter((id) => typeof id === "string") : []);
  const modelCalls = calls + selectedCases.length * 2;

  return <form className="ai-benchmark-controls" action={action}>
    <input type="hidden" name="suite" value={"suite" in target ? target.suite : regression ? "regression" : "saved"} />
    {"caseId" in target && <input type="hidden" name="caseId" value={target.caseId} />}
    {regressionOptions && regressionOptions.cases.length > 0 && <details className="ai-regression-cases">
      <summary>Include saved cases ({selectedCases.length} of {regressionOptions.limit})</summary>
      <fieldset aria-label="Saved cases to include">
        {regressionOptions.cases.map(({ id, name }) => {
          const checked = selectedCases.includes(id);
          return <label key={id}>
            <input type="checkbox" name="regressionCaseId" value={id} checked={checked}
              disabled={pending || (!checked && selectedCases.length >= regressionOptions.limit)}
              onChange={(event) => setSelectedCases(event.target.checked ?
                [...selectedCases, id] : selectedCases.filter((selected) => selected !== id))} />
            <span>{name}</span>
          </label>;
        })}
      </fieldset>
    </details>}
    <label htmlFor="benchmark-routing">Model selection</label>
    <select name="routing" id="benchmark-routing" value={routing} disabled={pending || !available}
      onChange={(event) => setRouting(event.target.value === "live" ? "live" : "default")}>
      <option value="default">Default model</option><option value="live">Live chat routing</option>
    </select>
    <label htmlFor="benchmark-experiment">Prompt to test</label>
    <select name="experiment" id="benchmark-experiment" value={experiment} disabled={pending || !available}
      onChange={(event) => setExperiment(event.target.value === followUpExperiment.id ? followUpExperiment.id : "")}>
      <option value="">Feedback guidance</option><option value={followUpExperiment.id}>{followUpExperiment.label}</option>
    </select>
    {experiment ? <input type="hidden" name="guidance" value="completeness" /> : <>
      <label htmlFor="benchmark-guidance">Guidance to test</label>
      <select name="guidance" id="benchmark-guidance" value={guidance} disabled={pending || !available}
        onChange={(event) => setGuidance(event.target.value as AppDraftGuidance)}>
        {(Object.keys(chatGuidance) as AppDraftGuidance[]).map((key) => <option key={key} value={key}>{aiReviewReasons[key]}</option>)}
      </select>
    </>}
    {!experiment && proposed && <button className="trace-control" type="button" disabled={pending || !available}
      onClick={() => setGuidance(proposed)}>Test suggested {aiReviewReasons[proposed].toLowerCase()} guidance</button>}
    {judgeAvailable && <label className="ai-benchmark-judge"><input type="checkbox" name="judge" value="jev"
      disabled={pending || !available} /> Assess fictional replies with Jev</label>}
    <button className="button button-primary" type="submit" disabled={pending || !available}>
      {pending ? "Running comparison…" : regression ? "Run regression" : "Run comparison"}
    </button>
    {regression && <p className="field-hint" aria-live="polite">{modelCalls} AI calls per run.</p>}
    {state.error ? <p className="field-hint" role="alert">{state.error}</p> :
      <p className="field-hint" role="status">{pending ? "Running both prompts on the same synthetic input." :
        !available ? "Connect an AI provider to run comparisons." : state.saved ? "Comparison complete." :
          regression ? null : `${modelCalls} AI calls per run.`}</p>}
    <details className="ai-benchmark-instruction">
      <summary>Guidance text</summary>
      <p>{experiment ? followUpExperiment.instruction : chatGuidance[guidance]}</p>
    </details>
  </form>;
}
