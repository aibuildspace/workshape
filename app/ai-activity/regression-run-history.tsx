import { RecordRow } from "@/components/record-row";
import Link from "next/link";
import type { Actor } from "@/lib/accounts";
import { aiReviewReasons, chatRegressionDecisions, type ChatRegressionDecision } from "@/lib/ai-activity-types";
import { benchmarkVersionOptions, followUpExperiment } from "@/lib/ai-chat-experiments";
import { listChatRegressionRuns } from "@/lib/ai-chat-regression-review";
import type { RegressionResultFilter } from "@/lib/ai-chat-regression-comparison";
import { date } from "./display";

export function regressionRunHref(runId?: string, historyPage?: number, anchor = "regression-results", filter: RegressionResultFilter = "all") {
  const query = new URLSearchParams({ view: "evaluations", suite: "regression" });
  if (runId) query.set("run", runId);
  if (historyPage) query.set("historyPage", String(historyPage));
  if (filter !== "all") query.set("results", filter);
  return `/ai-activity?${query}#${anchor}`;
}

export function RegressionReviewStatus({ decision }: { decision?: ChatRegressionDecision | null }) {
  return <span className={`trace-check-result${decision === "accepted" ? " is-passed" : decision === "follow_up" ? " is-failed" : ""}`}>
    {decision ? chatRegressionDecisions[decision] : "Awaiting review"}
  </span>;
}

export function RegressionRunHistory({ actor, activeRunId, selectedRunId, historyPage }: {
  actor: Actor;
  activeRunId: string;
  selectedRunId?: string;
  historyPage?: number;
}) {
  const { rows, page, pages, total } = listChatRegressionRuns(actor, historyPage);
  return <details className="ai-regression-history" id="regression-history" open={selectedRunId || historyPage ? true : undefined}>
    <summary>Run history ({total})</summary>
    <div className="ai-trace-table-wrap" role="region" tabIndex={0} aria-label="Regression runs">
      <table>
        <thead><tr><th scope="col">Completed</th><th scope="col">Prompt and guidance</th>
          <th scope="col">Cases</th><th scope="col">Review</th></tr></thead>
        <tbody>{rows.map(({ id, model, promptVersion, suiteVersion, guidance, completedAt, caseCount, decision }) => <RecordRow key={id}>
          <th scope="row">
            <Link data-row-action className="text-link" href={regressionRunHref(id, historyPage ? page : undefined)}
              aria-current={activeRunId === id ? "true" : undefined}>
              <time dateTime={completedAt}>{date(completedAt)}</time>
            </Link>
            <small className="ai-benchmark-expectation">{benchmarkVersionOptions(suiteVersion).routing === "live" ? "Live routing" : model}</small>
          </th>
          <td><code>{promptVersion}</code> · {benchmarkVersionOptions(suiteVersion).experiment ? followUpExperiment.label : aiReviewReasons[guidance]}</td>
          <td>{caseCount}</td>
          <td><RegressionReviewStatus decision={decision} /></td>
        </RecordRow>)}</tbody>
      </table>
    </div>
    {pages > 1 && <nav className="ai-trace-pagination" aria-label="Regression history pages">
      {page > 1 && <Link className="trace-control" href={regressionRunHref(selectedRunId, page - 1, "regression-history")}>Previous</Link>}
      <span>Page {page} of {pages}</span>
      {page < pages && <Link className="trace-control" href={regressionRunHref(selectedRunId, page + 1, "regression-history")}>Next</Link>}
    </nav>}
  </details>;
}
