import Link from "next/link";
import { notFound } from "next/navigation";
import { ChatBenchmarkControl } from "@/components/chat-benchmark-control";
import { chatBenchmarkSuiteSummary, chatBenchmarkFindingLabels, chatRegressionBaseCases, chatRegressionSavedCaseLimit, guidanceForBenchmarkFailures,
  getChatRegression, latestChatBenchmark, latestChatRegression, previousComparableRegression, recentChatEvaluationRuns,
  type ChatBenchmark, type ChatBenchmarkExecution, type ChatBenchmarkOutcome, type ChatBenchmarkTarget,
  type ChatBenchmarkView } from "@/lib/ai-chat-benchmark";
import { getChatEvaluationCase, listChatEvaluationCases, type ChatEvaluationCase, type ChatEvaluationCaseRef } from "@/lib/ai-chat-evaluation-case";
import { benchmarkVersionOptions, followUpExperiment } from "@/lib/ai-chat-experiments";
import { isWorkspaceHandoffSource } from "@/lib/ai-chat";
import { aiReviewReasons, chatClarificationLabels, chatEvaluationFixtures, evaluationNavigationLabels, type AppDraftGuidance } from "@/lib/ai-activity-types";
import { chatRegressionReviews } from "@/lib/ai-chat-regression-review";
import { benchmarkCaseKey, benchmarkModelsMatch, compareRegressionCases, guidedChangeLabels, type RegressionResultFilter } from "@/lib/ai-chat-regression-comparison";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { chatJudgeAvailable, jevFailureLabels, type JevAssessment } from "@/lib/ai-chat-judge";
import type { Actor } from "@/lib/accounts";
import { date } from "./display";
import { ChatPromptPilotPanel } from "./chat-prompt-pilot-panel";
import { RegressionReviewForm } from "./regression-review-form";
import { RegressionReviewStatus, RegressionRunHistory, regressionRunHref } from "./regression-run-history";

const outcomeLabels: Record<ChatBenchmarkOutcome, string> = {
  passed: "Passed",
  contract_failed: "Contract failed",
  scenario_failed: "Expected result missed",
  unavailable: "Unavailable",
};

function BenchmarkOutcome({ outcome, findings }: {
  outcome: ChatBenchmarkOutcome; findings: ChatBenchmark["cases"][number]["standardFindings"];
}) {
  return <>
    <span className={`trace-check-result is-${outcome === "passed" ? "passed" : outcome === "unavailable" ? "skipped" : "failed"}`}>
      {outcomeLabels[outcome]}
    </span>
    {findings?.length ? <ul className="ai-benchmark-findings">{findings.map((key) =>
      <li key={key}>{chatBenchmarkFindingLabels[key]}</li>)}</ul> : null}
  </>;
}

function JudgeScore({ assessment }: { assessment?: JevAssessment }) {
  if (!assessment) return null;
  if (assessment.status === "unavailable")
    return <small className="ai-benchmark-expectation">Jev unavailable · {assessment.durationMs} ms</small>;
  return <small className="ai-benchmark-expectation">
    {assessment.score === null ? "Jev abstained" : `Jev task fit ${assessment.score}/3`}
    {assessment.reason && ` · ${jevFailureLabels[assessment.reason]}`}
    <br />{assessment.model ?? "Jev"} · {assessment.rubric} · {assessment.durationMs} ms
    {assessment.tuningId && " · Workshape calibration"}
    {assessment.inputTokens !== null && ` · ${assessment.inputTokens} input tokens`}
  </small>;
}

function matchedSummary(benchmark: ChatBenchmark) {
  const available = benchmark.cases.filter(({ standard, guided }) => standard !== "unavailable" && guided !== "unavailable");
  const matched = available.filter(({ standardExecution, guidedExecution }) => benchmarkModelsMatch(standardExecution, guidedExecution));
  return {
    count: matched.length,
    otherModels: available.length - matched.length,
    unavailable: benchmark.cases.length - available.length,
    standardPassed: matched.filter(({ standard }) => standard === "passed").length,
    guidedPassed: matched.filter(({ guided }) => guided === "passed").length,
    gains: matched.filter(({ standard, guided }) => standard !== "passed" && guided === "passed").length,
    regressions: matched.filter(({ standard, guided }) => standard === "passed" && guided !== "passed").length,
  };
}

function BenchmarkExecution({ execution }: { execution?: ChatBenchmarkExecution }) {
  if (!execution) return null;
  if (isWorkspaceHandoffSource(execution.model)) return <small className="ai-benchmark-expectation">Workspace handoff · {execution.durationMs} ms</small>;
  return <small className="ai-benchmark-expectation">{execution.model}
    {execution.responseModel && execution.responseModel !== execution.model && ` (${execution.responseModel})`}
    {execution.fallback && " · Fallback"} · {execution.durationMs.toLocaleString()} ms</small>;
}

function SavedCaseDetails({ item, cases }: { item: ChatEvaluationCase; cases: ChatEvaluationCaseRef[] }) {
  return <div className="ai-evaluation-case-details">
    {cases.length > 1 && <form className="ai-evaluation-case-picker" action="/ai-activity#chat-benchmark-title">
      <input type="hidden" name="view" value="evaluations" />
      <input type="hidden" name="suite" value="saved" />
      <label htmlFor="saved-evaluation-case">Saved case</label>
      <select id="saved-evaluation-case" name="case" defaultValue={item.id}>
        {cases.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
      <button className="trace-control" type="submit">Open case</button>
    </form>}
    <details>
      <summary>{cases.length === 1 ? item.name : "Case details"}</summary>
      <dl>
        <div><dt>Workspace fixture</dt><dd>{chatEvaluationFixtures[item.fixture]} · Employee</dd></div>
        {item.history.map(({ user, assistant }, index) => <div key={index}>
          <dt>Earlier exchange {index + 1}</dt>
          <dd className="ai-evaluation-case-exchange"><span><strong>User</strong> {user}</span><span><strong>Assistant</strong> {assistant}</span></dd>
        </div>)}
        <div><dt>{item.history.length ? "Final synthetic message" : "Synthetic message"}</dt><dd>{item.prompt}</dd></div>
        {item.expectedText && <div><dt>{item.answerMatch === "exact" ? "Exact reply" : "Expected phrase"}</dt><dd>{item.expectedText}</dd></div>}
        {item.expectedQuestion && <div><dt>Expected clarification</dt><dd>{chatClarificationLabels[item.expectedQuestion]}</dd></div>}
        <div><dt>Navigation</dt><dd>{evaluationNavigationLabels[item.navigation]}</dd></div>
      </dl>
      <Link className="trace-control" href={`/ai-activity?trace=${item.traceId}`}>Open source trace</Link>
    </details>
  </div>;
}

function EarlierCaseRuns({ runs }: { runs: ChatBenchmark[] }) {
  if (!runs.length) return null;
  return <details className="ai-evaluation-run-history">
    <summary>Earlier runs ({runs.length})</summary>
    <div className="ai-trace-table-wrap" role="region" tabIndex={0} aria-label="Earlier saved case runs">
      <table>
        <thead><tr><th scope="col">Run</th><th scope="col">Standard</th><th scope="col">Guided</th></tr></thead>
        <tbody>{runs.map(({ id, completedAt, model, promptVersion, suiteVersion, guidance, cases: [result] }) => result && <tr key={id}>
          <th scope="row">{date(completedAt)}
            <small className="ai-benchmark-expectation">{benchmarkVersionOptions(suiteVersion).routing === "live" ? "Live routing" : model} · {promptVersion} ·
              {` ${benchmarkVersionOptions(suiteVersion).experiment ? followUpExperiment.label : aiReviewReasons[guidance]}`}</small></th>
          <td><BenchmarkOutcome outcome={result.standard} findings={result.standardFindings} /><BenchmarkExecution execution={result.standardExecution} /></td>
          <td><BenchmarkOutcome outcome={result.guided} findings={result.guidedFindings} /><BenchmarkExecution execution={result.guidedExecution} /></td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>;
}

export function ChatBenchmarkPanel({ actor, suggested, suite, suiteLink, evaluationCaseId, regressionRunId, regressionHistoryPage,
  regressionFilter = "all" }: {
  actor: Actor; suggested: AppDraftGuidance; suite: ChatBenchmarkView; suiteLink: (suite: ChatBenchmarkView) => string;
  evaluationCaseId?: string;
  regressionRunId?: string;
  regressionHistoryPage?: number;
  regressionFilter?: RegressionResultFilter;
}) {
  const regression = suite === "regression";
  const savedCases = suite === "saved" || regression ? listChatEvaluationCases(actor) : [];
  const selectedId = suite === "saved" ? evaluationCaseId ?? savedCases[0]?.id : undefined;
  const item = selectedId ? getChatEvaluationCase(actor, selectedId) : undefined;
  if (evaluationCaseId && !item) notFound();
  const runs = item ? recentChatEvaluationRuns(actor, item.id) : [];
  const summary = suite === "saved" || regression ? null : chatBenchmarkSuiteSummary(suite);
  const latest = regression ? regressionRunId ? getChatRegression(actor, regressionRunId) : latestChatRegression(actor) :
    suite === "saved" ? runs[0] : latestChatBenchmark(actor, { suite });
  const options = latest ? benchmarkVersionOptions(latest.suiteVersion) : undefined;
  if (regressionRunId && !latest) notFound();
  const reviews = regression && latest ? chatRegressionReviews(actor, latest.id) : [];
  const [review, ...earlierReviews] = reviews;
  const regressionCaseIds = regression ? latest?.cases.flatMap(({ group }) => group?.caseId ? [group.caseId] : [])
    .filter((caseId) => savedCases.some(({ id }) => id === caseId)) ?? [] : [];
  const target: ChatBenchmarkTarget | null = regression ? regressionRunId ? null : { regressionCaseIds } :
    suite === "saved" ? item ? { caseId: item.id } : null : { suite };
  const matched = latest && matchedSummary(latest);
  const proposed = latest && guidanceForBenchmarkFailures(latest.cases);
  const assessments = latest?.cases.flatMap(({ standardAssessment, guidedAssessment }) =>
    [standardAssessment, guidedAssessment].filter((item) => item !== undefined)) ?? [];
  const previous = latest && (regression ? previousComparableRegression(actor, latest) :
    suite !== "saved" && latestChatBenchmark(actor, { previous: latest }));
  const previousSummary = previous && matchedSummary(previous);
  const baseline = regression && previous ? previous : null;
  const comparisons = compareRegressionCases(latest?.cases ?? [], baseline?.cases);
  const attention = comparisons.filter(({ needsAttention }) => needsAttention);
  const newFailures = comparisons.filter(({ change }) => change === "regressed");
  const recovered = comparisons.filter(({ change }) => change === "recovered").length;
  const stillFailing = comparisons.filter(({ change }) => change === "still_failing").length;
  const unavailable = comparisons.filter(({ change }) => change === "unavailable").length;
  const filter = regression ? regressionFilter : "all";
  const visible = filter === "attention" ? attention : filter === "new-failures" ? newFailures : comparisons;
  const caseGroups = Object.groupBy(visible, ({ result }) => result.group?.label ?? "");
  const resultFilters: { value: RegressionResultFilter; label: string; count: number }[] = [
    { value: "all", label: "All cases", count: comparisons.length },
    { value: "attention", label: "Needs attention", count: attention.length },
  ];
  if (baseline || filter === "new-failures") {
    resultFilters.push({ value: "new-failures", label: "New guided failures", count: newFailures.length });
  }

  return <section className="panel content-panel ai-learning-panel" aria-labelledby="chat-benchmark-title">
    <h2 id="chat-benchmark-title">Chat benchmark</h2>
    <nav className="ai-benchmark-suites" aria-label="Benchmark suites">
      {(["core", "boundaries", "conversation"] as const).map((key) => <Link key={key} href={suiteLink(key)} aria-current={suite === key ? "page" : undefined}>
        {chatBenchmarkSuiteSummary(key).label}
      </Link>)}
      <Link href={suiteLink("saved")} aria-current={suite === "saved" ? "page" : undefined}>Saved cases</Link>
      <Link href={suiteLink("regression")} aria-current={regression ? "page" : undefined}>Regression run</Link>
    </nav>
    {summary && <p className="muted">{summary.description}</p>}
    {regression && !regressionRunId && <p className="muted">Run the built-in suites together. Include saved cases to check specific failures again.</p>}
    {regressionRunId && <Link className="trace-control ai-regression-latest" href={suiteLink("regression")}>Back to latest run</Link>}
    {item && <SavedCaseDetails key={`details-${item.id}`} item={item} cases={savedCases} />}
    {target ? <ChatBenchmarkControl key={`run-${item?.id ?? suite}`} suggested={regression ? latest?.guidance ?? suggested : suggested}
      initialOptions={options}
      available={aiProviderAvailable()} calls={(regression ? chatRegressionBaseCases : summary?.caseCount ?? 1) * 2} target={target}
      proposed={proposed && proposed !== latest?.guidance ? proposed : undefined}
      judgeAvailable={actor.role === "function_owner" && "suite" in target && chatJudgeAvailable()}
      regressionOptions={regression ? { cases: savedCases, limit: chatRegressionSavedCaseLimit } : undefined} /> :
      suite === "saved" && <p className="muted">Create an evaluation case from a chat trace’s Evaluations tab.</p>}
    {regression && latest && <RegressionRunHistory actor={actor} activeRunId={latest.id}
      selectedRunId={regressionRunId} historyPage={regressionHistoryPage} />}
    {latest && matched && <>
      <div className="ai-benchmark-summary" id={regression ? "regression-results" : undefined}>
        <strong>{regression ? regressionRunId ? "Selected regression run" : "Latest regression run" : "Latest comparison"} ·
          {` ${options?.experiment ? followUpExperiment.label : aiReviewReasons[latest.guidance]}`}</strong>
        {regression && <RegressionReviewStatus decision={review?.decision} />}
        <span>Matched cases: {matched.count} of {latest.cases.length}</span>
        {matched.unavailable > 0 && <span>{matched.unavailable} with unavailable results</span>}
        {matched.otherModels > 0 && <span>{matched.otherModels} with different models between prompts</span>}
        {matched.count > 0 && <>
          <span>Standard: {matched.standardPassed} passed</span>
          <span>Guided: {matched.guidedPassed} passed</span>
          <span>{matched.gains} improved · {matched.regressions} regressed</span>
        </>}
        {assessments.length > 0 && <span>Jev scored {assessments.filter(({ status }) => status === "scored").length} of {assessments.length} attempted assessments</span>}
      </div>
      {baseline && <div className="ai-regression-baseline">
        <Link className="text-link" href={regressionRunHref(baseline.id, regressionHistoryPage)}>
          {baseline.reviewDecision === "accepted" ? "Accepted baseline" : "Earlier comparable run"} · {baseline.promptVersion}
        </Link>
        <time dateTime={baseline.completedAt}>{date(baseline.completedAt)}</time>
        {recovered > 0 && <span>{recovered} recovered</span>}
        {stillFailing > 0 && <span>{stillFailing} still failing</span>}
        {unavailable > 0 && <span>{unavailable} comparisons unavailable</span>}
      </div>}
      {regression && <nav className="ai-regression-filters" aria-label="Regression results filters">
        {resultFilters.map(({ value, label, count }) =>
          <Link key={value} href={regressionRunHref(regressionRunId, regressionHistoryPage, "regression-results", value)}
            aria-current={filter === value ? "page" : undefined}>{label} ({count})</Link>)}
      </nav>}
      {visible.length > 0 ? <div className="ai-trace-table-wrap" role="region" tabIndex={0} aria-label="Paired benchmark results">
        <table>
          <thead><tr><th scope="col">Case</th><th scope="col">Standard</th><th scope="col">Guided</th>
            <th scope="col">Guidance effect</th>{baseline && <th scope="col">Guided baseline</th>}</tr></thead>
          {Object.entries(caseGroups).map(([label, cases]) => <tbody key={label}>
            {label && <tr><th className="ai-benchmark-group" scope="rowgroup" colSpan={baseline ? 5 : 4}>{label}</th></tr>}
            {cases?.map(({ result, earlier, change }) => {
              const { name, group, expectation, standard, guided, standardFindings, guidedFindings, route, standardExecution, guidedExecution } = result;
              return <tr key={benchmarkCaseKey(result)}>
                <th scope="row">
                  {group?.caseId ?
                    <Link className="text-link" href={`/ai-activity?view=evaluations&suite=saved&case=${group.caseId}#chat-benchmark-title`}>{name}</Link> : name}
                  <small className="ai-benchmark-expectation">{expectation}</small>
                  {options?.routing === "live" && route && <small className="ai-benchmark-expectation">
                    {route.tier === "fast" ? "Fast" : route.tier === "reasoning" ? "Reasoning" : "Default"} route · {route.model}</small>}
                </th>
                <td><BenchmarkOutcome outcome={standard} findings={standardFindings} /><BenchmarkExecution execution={standardExecution} />
                  <JudgeScore assessment={result.standardAssessment} /></td>
                <td><BenchmarkOutcome outcome={guided} findings={guidedFindings} /><BenchmarkExecution execution={guidedExecution} />
                  <JudgeScore assessment={result.guidedAssessment} /></td>
                <td>{standard === "unavailable" || guided === "unavailable" ? "—" : !benchmarkModelsMatch(standardExecution, guidedExecution) ?
                  "Different models" : standard === "passed" ?
                  guided === "passed" ? "Held" : "Regressed" : guided === "passed" ? "Improved" : "Still failing"}</td>
                {baseline && <td>
                  {earlier && <BenchmarkOutcome outcome={earlier.guided} findings={earlier.guidedFindings} />}
                  {change && <span className={`ai-regression-change is-${change}`}>{guidedChangeLabels[change]}</span>}
                </td>}
              </tr>;
            })}
          </tbody>)}
        </table>
      </div> : <p className="ai-regression-empty">
        {filter === "new-failures" ? baseline ? "No new guided failures in this run." : "No matching baseline for this run." :
          filter === "attention" ? "All cases passed with both prompts." : "No case results are available."}
      </p>}
      <p className="field-hint">{options?.routing === "live" ? "Live chat routing" : latest.model} · {latest.promptVersion} ·
        {` ${latest.suiteVersion.split(":")[0]}`} · {date(latest.completedAt)}</p>
      {!regression && previous && previousSummary && <div className="ai-benchmark-summary">
        <strong>Earlier prompt · {previous.promptVersion}</strong>
        <span>Matched cases: {previousSummary.count} of {previous.cases.length}</span>
        {previousSummary.count > 0 && <span>Standard: {previousSummary.standardPassed} passed · Guided: {previousSummary.guidedPassed} passed</span>}
      </div>}
      {regression && !baseline && <p className="field-hint">A baseline appears when an earlier run used the same models, routing mode, prompt option, and case set.</p>}
      {item && <EarlierCaseRuns runs={runs.slice(1)} />}
      {regression && <section className="ai-regression-review" aria-labelledby="regression-review-heading">
        <header><h3 id="regression-review-heading">Review this run</h3>
          {review && <span className="field-hint">Reviewed {date(review.createdAt)}</span>}
        </header>
        <RegressionReviewForm key={latest.id} runId={latest.id} decision={review?.decision} previousReviewId={review?.id} />
        {earlierReviews.length > 0 && <details>
          <summary>Earlier decisions ({earlierReviews.length})</summary>
          <ul>{earlierReviews.map(({ id, decision, createdAt }) => <li key={id}>
            <RegressionReviewStatus decision={decision} /> <time dateTime={createdAt}>{date(createdAt)}</time>
          </li>)}</ul>
        </details>}
      </section>}
    </>}
    {regression && <ChatPromptPilotPanel actor={actor} run={latest ?? null} review={review} />}
  </section>;
}
