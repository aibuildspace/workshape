import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { AiFeedbackLearningControl } from "@/components/ai-feedback-learning-control";
import { Shell } from "@/components/shell";
import { getAiActivity, isAiActivityKind, listAiActivities, type AiActivity, type AiActivityFilters } from "@/lib/ai-activity";
import { aiActivityKinds, aiReviewReasons, appDraftGuidance, chatGuidance } from "@/lib/ai-activity-types";
import { isChatBenchmarkSuite, type ChatBenchmarkView } from "@/lib/ai-chat-benchmark";
import { chatEvaluation } from "@/lib/ai-chat-evals";
import { aiModelRoute } from "@/lib/ai-model-routing";
import { chatEvaluationCaseForTrace } from "@/lib/ai-chat-evaluation-case";
import { chatPromptPilotEvidence } from "@/lib/ai-chat-prompt-pilot";
import { appDraftEvaluation } from "@/lib/ai-draft-evals";
import type { AiLearningKind } from "@/lib/ai-feedback";
import { requireActor } from "@/lib/web-auth";

import { ChatBenchmarkPanel } from "./chat-benchmark-panel";
import { chatCheckScore, date, duration, number, traceStatus, traceTitle } from "./display";
import { regressionRunHref } from "./regression-run-history";
import { TraceFilters } from "./trace-filters";
import { TraceInspector } from "./trace-inspector";

const dayFormat = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "Australia/Sydney" });
const shortTime = new Intl.DateTimeFormat("en-AU", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Australia/Sydney",
});
const percent = (part: number, total: number) => total ? `${Math.round(100 * part / total)}%` : "—";
type ActivityWindow = ReturnType<typeof listAiActivities>;

function TraceOverview({ history, summary }: Pick<ActivityWindow, "history" | "summary">) {
  const peak = Math.max(1, ...history.map(({ succeeded, failed }) => succeeded + failed));
  const ceiling = Math.ceil(peak / 2) * 2;
  const hasHistory = history.some(({ succeeded, failed }) => succeeded + failed > 0);
  const labels = [0, Math.floor((history.length - 1) / 2), history.length - 1];

  return <section className="trace-overview" aria-label="Metrics for matching traces">
    <dl className="ai-trace-summary">
      <div><dt>Success rate</dt><dd>{percent(summary.succeeded, summary.attempts)}
        <small>{number.format(summary.succeeded)} of {number.format(summary.attempts)} calls</small></dd></div>
      <div><dt>p95 latency</dt><dd>{duration(summary.p95)}<small>Median {duration(summary.p50)}</small></dd></div>
      <div><dt>Human quality</dt><dd>{summary.score === null ? "—" : `${summary.score.toFixed(1)} / 5`}
        <small>{summary.reviewed} scored{summary.olderReviews ? ` · ${summary.olderReviews} earlier` : ""}</small></dd></div>
      <div><dt>Reported use</dt><dd>{percent(summary.used, summary.outcomes)}
        <small>{summary.used} of {summary.outcomes} reported outcomes</small></dd></div>
    </dl>
    <details className="trace-trend">
      <summary>Trace volume <span>{history.length} days</span></summary>
      <figure className="trace-volume" aria-label="Trace volume by day">
        <figcaption>
          <p>24-hour intervals</p>
          <div className="trace-legend"><span>Succeeded</span><span>Failed</span></div>
        </figcaption>
        <div className="trace-volume-plot">
          <div className="trace-volume-scale trace-mono" aria-hidden="true"><span>{ceiling}</span><span>{ceiling / 2}</span><span>0</span></div>
          <div className="trace-volume-grid">
            {!hasHistory && <p className="trace-no-volume">No calls in this period</p>}
            <ul className="trace-volume-bars">
              {history.map(({ end, succeeded, failed }) => {
                const label = `Through ${date(end)} · ${succeeded} succeeded · ${failed} failed`;
                return <li key={end} title={label}><span className="sr-only">{label}</span>
                  <span className="trace-volume-passed" style={{ height: `${100 * succeeded / ceiling}%` }} />
                  <span className="trace-volume-failed" style={{ height: `${100 * failed / ceiling}%` }} />
                </li>;
              })}
            </ul>
            <div className="trace-volume-dates" aria-hidden="true">{labels.map((index) =>
              <span key={index}>{dayFormat.format(new Date(history[index].end))}</span>)}</div>
          </div>
        </div>
      </figure>
    </details>
  </section>;
}

function TraceTable({ data, href }: {
  data: ActivityWindow; href: (page: number, trace?: string) => string;
}) {
  const { rows, summary, page, pages, pageSize } = data;
  return <section className="ai-trace-results" aria-labelledby="trace-results-heading">
    <div className="ai-trace-results-header">
      <h2 id="trace-results-heading">Traces</h2>
      <span>{summary.attempts ? `${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + rows.length} of ${number.format(summary.attempts)}` :
        "0 traces"}</span>
    </div>
    {!rows.length ? <div className="ai-trace-empty">
      <strong>No matching traces</strong>
      <p className="muted">Adjust the filters or run an AI feature to see activity here.</p>
    </div> : <table className="trace-table" role="table">
      <thead role="rowgroup"><tr role="row">
        <th scope="col">Trace</th><th scope="col">Status</th>
        <th scope="col" className="trace-table-model">Model</th>
        <th scope="col" className="trace-table-finished">Finished <span className="sr-only">Sydney time</span></th>
        <th scope="col" className="trace-table-latency">Latency</th>
        <th scope="col" className="trace-table-score">Evaluation</th>
        <th scope="col" aria-label="Open trace" className="trace-table-open" />
      </tr></thead>
      <tbody role="rowgroup">{rows.map((row) => {
        const checks = row.chatChecks && chatCheckScore(row.chatChecks);
        return <tr key={row.id} role="row">
          <th scope="row" role="rowheader"><Link id={`trace-${row.id}`} href={href(page, row.id)} prefetch={false} className="trace-table-link">
            <strong>{traceTitle(row)}</strong><code>{row.id.slice(0, 8)}</code>
          </Link></th>
          <td role="cell" className="trace-table-state"><span className={`ai-trace-status is-${row.status}`}>{traceStatus(row)}</span></td>
          <td role="cell" className="trace-table-model"><code>{row.model}</code></td>
          <td role="cell" className="trace-table-finished"><time dateTime={row.createdAt} title={date(row.createdAt)}>
            {shortTime.format(new Date(row.createdAt))}</time></td>
          <td role="cell" className="trace-table-latency trace-mono">{duration(row.durationMs)}</td>
          <td role="cell" className="trace-table-score">
            {checks && <div>{checks.passed} of {checks.total} checks</div>}
            {row.reviewScore !== null ?
              <span className="trace-table-rating">{row.reviewScore}/5 review{row.reviewCriteria === null && <small>Earlier rubric</small>}</span> :
              row.status === "succeeded" ? "Awaiting review" : row.chatChecks ? null : "—"}
          </td>
          <td role="cell" aria-hidden="true" className="trace-table-open">›</td>
        </tr>;
      })}</tbody>
    </table>}
    {pages > 1 && <nav className="ai-trace-pagination" aria-label="Trace pages">
      {page > 1 && <Link className="trace-control" href={href(page - 1)}>Previous</Link>}
      <span>Page {page} of {pages}</span>
      {page < pages && <Link className="trace-control" href={href(page + 1)}>Next</Link>}
    </nav>}
  </section>;
}

function LearningEvaluation({ kind, learning, chatModels, suite }: {
  kind: AiLearningKind; learning: ReturnType<typeof appDraftEvaluation> | ReturnType<typeof chatEvaluation>;
  chatModels?: string[]; suite?: ChatBenchmarkView;
}) {
  const chat = kind === "chat";
  const headingId = chat ? "chat-evaluation" : "app-draft-evaluation";
  const title = chat ? "Chat evaluations" : "App draft evaluations";
  const checkLabel = chat ? "Contract checks" : "Form checks";
  const guidance = chat ? chatGuidance : appDraftGuidance;
  const evidence = learning.focus && ("traces" in learning.focus
    ? `${learning.focus.traces} recent traces` : `${learning.focus.reviews} recent low scores`);
  function evidenceHref(trace: string) {
    const query = new URLSearchParams({ view: "evaluations", trace, traceTab: "evaluations" });
    if (chat) {
      query.set("chatModel", learning.model);
      if (suite) query.set("suite", suite);
    }
    return `/ai-activity?${query}`;
  }
  return <section className="panel content-panel ai-trace-panel ai-learning-panel" aria-labelledby={headingId}>
    <div className="ai-learning-header"><div>
      <h2 id={headingId}>{title}</h2>
      <p className="muted">Compare {checkLabel.toLowerCase()} and reviews for the current prompt version on {learning.model}.</p>
    </div><AiFeedbackLearningControl kind={kind} enabled={learning.enabled} /></div>
    {chatModels && chatModels.length > 1 && <form className="ai-benchmark-controls" action="/ai-activity#chat-evaluation">
      <input type="hidden" name="view" value="evaluations" />
      <input type="hidden" name="suite" value={suite} />
      <label htmlFor="chat-evaluation-model">Chat model</label>
      <select id="chat-evaluation-model" name="chatModel" defaultValue={learning.model}>
        {chatModels.map((model) => <option key={model} value={model}>{model}</option>)}
      </select>
      <button className="trace-control" type="submit">Show evaluations</button>
    </form>}
    <div className="ai-learning-focus" role="status">
      <strong>{learning.enabled ? "Feedback learning enabled" : "Feedback learning paused"}</strong>
      {learning.focus ? <p>
        {learning.enabled ? "Current focus" : "Suggested focus"} · {aiReviewReasons[learning.focus.reason]} ({evidence}).
      </p> : <p>{chat
        ? "Guidance starts when two recent traces flag the same issue through a low review score or a blocked workspace reference."
        : "Guidance starts after two recent scores of 1–3 flag the same improvement area."}</p>}
    </div>
    {learning.focus && <details className="ai-learning-instruction">
      <summary>Guidance instruction</summary>
      <p>{guidance[learning.focus.reason]}</p>
    </details>}
    {learning.evidence.length > 0 && <details className="ai-learning-evidence">
      <summary>{learning.focus ? "Focus evidence" : "Recent feedback signals"} ({learning.evidence.length})</summary>
      <ul>
        {learning.evidence.map(({ traceId, at, review, blockedReference }) => <li key={traceId}>
          <div>
            <time dateTime={at}>{shortTime.format(new Date(at))}</time>
            {review && <span>Your review · {review.score}/5 · {aiReviewReasons[review.reason]}</span>}
            {blockedReference && <span>Failed reply check · Accuracy</span>}
          </div>
          <Link className="text-link" href={evidenceHref(traceId)} aria-label={`Review trace from ${shortTime.format(new Date(at))}`}>
            Review trace
          </Link>
        </li>)}
      </ul>
    </details>}
    {learning.groups.length > 0 ? <>
      <div className="ai-trace-table-wrap" role="region" tabIndex={0} aria-label={`${title} results`}><table>
        <thead><tr><th scope="col">Prompt approach</th><th scope="col">Calls</th>
          <th scope="col">{chat ? "Calls passing contract checks" : "Drafts passing form checks"}</th>
          <th scope="col">Reviewer score</th><th scope="col">Reported used</th></tr></thead>
        <tbody>{learning.groups.map((row) => <tr key={row.guidance ?? "standard"}>
          <th scope="row">{row.guidance ? `Guided · ${aiReviewReasons[row.guidance]}` : "Standard"}</th>
          <td>{row.attempts}</td><td>{row.checked ? `${row.passed} of ${row.checked} passed` : "—"}</td>
          <td>{row.averageScore === null ? "—" : `${row.averageScore} / 5 (${row.reviewed})`}
            {row.earlierReviews > 0 && <small className="ai-earlier-reviews">{row.earlierReviews} earlier</small>}</td>
          <td>{row.outcomes ? `${row.used} of ${row.outcomes}` : "—"}</td>
        </tr>)}</tbody>
      </table></div>
      <p className="field-hint">{chat
        ? "Contract checks cover response structure, app links, and workspace actions."
        : "Form checks cover the definition and open questions."} These groups reflect observed calls.</p>
    </> : <p className="muted">{chat ? "Your next chat request will start this comparison." : "Your next app draft will start this comparison."}</p>}
  </section>;
}

export default async function AiActivityPage({ searchParams }: PageProps<"/ai-activity">) {
  const actor = await requireActor();
  const params = await searchParams;
  const id = typeof params.id === "string" ? params.id.trim().toLowerCase() : "";
  const validId = !id || z.uuid().safeParse(id).success;
  const evaluations = params.view === "evaluations" && params.trace === undefined;
  const chatModels = [...new Set([aiModelRoute("default").model, aiModelRoute("fast").model, aiModelRoute("reasoning").model])];
  const chatModel = typeof params.chatModel === "string" && chatModels.includes(params.chatModel) ? params.chatModel : chatModels[0];
  const suite = params.suite === "regression" || params.suite === "saved" || isChatBenchmarkSuite(params.suite) ? params.suite : "core";
  const evaluationCaseId = suite === "saved" && params.case !== undefined ? z.uuid().safeParse(params.case) : undefined;
  const regressionRunId = suite === "regression" && params.run !== undefined ? z.uuid().safeParse(params.run) : undefined;
  const regressionHistoryPage = suite === "regression" && typeof params.historyPage === "string" && /^[1-9]\d{0,6}$/.test(params.historyPage)
    ? Number(params.historyPage) : undefined;
  const regressionFilter = params.results === "attention" || params.results === "new-failures" ? params.results : "all";
  if (evaluations && (evaluationCaseId?.success === false || regressionRunId?.success === false)) notFound();
  const filter: AiActivityFilters = {
    days: params.range === "all" ? undefined : params.range === "7" ? 7 : 30,
    kind: typeof params.kind === "string" && isAiActivityKind(params.kind) ? params.kind : undefined,
    status: params.status === "succeeded" || params.status === "failed" ? params.status : undefined,
    reviewed: params.reviewed === "reviewed" || params.reviewed === "pending" ? params.reviewed : undefined,
    id: id ? validId ? id : "invalid" : undefined,
    sort: params.sort === "slowest" ? "slowest" : undefined,
    page: typeof params.page === "string" && /^[1-9]\d{0,8}$/.test(params.page) ? Number(params.page) : 1,
  };
  function filterQuery(current: AiActivityFilters) {
    const query = new URLSearchParams();
    if (current.days !== 30) query.set("range", current.days === 7 ? "7" : "all");
    if (current.kind) query.set("kind", current.kind);
    if (current.status) query.set("status", current.status);
    if (current.reviewed) query.set("reviewed", current.reviewed);
    if (current.id && current.id !== "invalid") query.set("id", current.id);
    if (current.sort) query.set("sort", current.sort);
    return query;
  }
  function filteredTraceHref(overrides: Partial<AiActivityFilters>) {
    const query = filterQuery({ ...filter, ...overrides });
    return `/ai-activity${query.size ? `?${query}` : ""}`;
  }
  function explorerLink(page: number, trace?: string, view?: "evaluations", benchmarkSuite: ChatBenchmarkView = suite) {
    const query = filterQuery(filter);
    if (page > 1) query.set("page", String(page));
    if (view) query.set("view", view);
    if (view === "evaluations" && chatModel !== chatModels[0]) query.set("chatModel", chatModel);
    if (view === "evaluations" && benchmarkSuite !== "core") query.set("suite", benchmarkSuite);
    if (trace) query.set("trace", trace);
    return `/ai-activity${query.size ? `?${query}` : ""}`;
  }
  if (params.trace !== undefined) {
    const parsed = z.uuid().safeParse(params.trace);
    const selected = parsed.success ? getAiActivity(actor, parsed.data.toLowerCase()) : null;
    if (!selected) notFound();
    const requestedSpan = typeof params.span === "string" && /^(0|[1-9]\d{0,15})$/.test(params.span) ? Number(params.span) : null;
    const linkedSpanId = requestedSpan === 0 || (Number.isSafeInteger(requestedSpan) && selected.spans.some(({ id }) => id === requestedSpan))
      ? requestedSpan : null;
    const unavailableSpanLink = params.span !== undefined && linkedSpanId === null;
    const backToEvaluations = params.view === "evaluations";
    const initialEvaluation = params.traceTab === "evaluations" && linkedSpanId === null;
    const evidence = selected.promptPilotEventId ? chatPromptPilotEvidence(actor, selected.promptPilotEventId) : null;
    const back = backToEvaluations ? `${explorerLink(1, undefined, "evaluations")}#${selected.kind === "app_draft" ? "app-draft-evaluation" : "chat-evaluation"}`
      : `${explorerLink(filter.page ?? 1)}#trace-${selected.id}`;
    return <Shell actor={actor} section="ai-activity">
      <div className="ai-trace-workspace">
        <TraceInspector key={`${selected.id}:${linkedSpanId ?? (initialEvaluation ? "evaluation" : unavailableSpanLink ? "unavailable" : "trace")}`}
          row={selected} back={back} backToEvaluations={backToEvaluations} initialEvaluation={initialEvaluation}
          linkedSpanId={linkedSpanId} unavailableSpanLink={unavailableSpanLink}
          pilotEvidenceHref={evidence ? regressionRunHref(evidence.runId, undefined, "chat-prompt-pilot") : undefined}
          evaluationCase={selected.kind === "chat" ? chatEvaluationCaseForTrace(actor, selected.id) : undefined} />
        <p className="ai-trace-privacy">Your traces are private. Workshape stores timing, usage, and review metadata.</p>
      </div>
    </Shell>;
  }

  const data = evaluations ? null : listAiActivities(actor, filter);
  const chatLearning = evaluations ? chatEvaluation(actor, chatModel) : null;
  const currentPage = data?.page ?? filter.page ?? 1;
  const traceHref = explorerLink(currentPage);
  const refinements = [
    filter.days !== 30 && { label: filter.days ? `Last ${filter.days} days` : "All time", remove: { days: 30 as const } },
    filter.kind && { label: aiActivityKinds[filter.kind], remove: { kind: undefined } },
    filter.status && { label: filter.status === "failed" ? "Failed" : "Succeeded", remove: { status: undefined } },
    filter.reviewed && { label: filter.reviewed === "pending" ? "Awaiting review" : "Reviewed", remove: { reviewed: undefined } },
    filter.sort && { label: "Slowest first", remove: { sort: undefined } },
    id && { label: validId ? `ID ${id.slice(0, 8)}` : "Invalid trace ID", remove: { id: undefined } },
  ].filter((item) => !!item);

  return <Shell actor={actor} section="ai-activity">
    <div className="ai-trace-workspace">
      <header className="workspace-heading catalog-heading trace-heading">
        <div><h1>AI activity</h1>
          <p className="muted">Only you can see your activity.</p></div>
      </header>
      <nav className="workspace-view-nav" aria-label="AI activity views">
        <Link href={traceHref} aria-current={evaluations ? undefined : "page"}>Traces</Link>
        <Link href={explorerLink(currentPage, undefined, "evaluations")} aria-current={evaluations ? "page" : undefined}>Evaluations</Link>
      </nav>
      {data ? <>
        <TraceOverview history={data.history} summary={data.summary} />
        <TraceFilters key={traceHref} active={refinements.length} showError={!validId} shortcuts={
          <nav className="trace-status-presets" aria-label="Trace status shortcuts">
            <Link href={filteredTraceHref({ status: undefined, reviewed: undefined })} scroll={false}
              aria-current={!filter.status && !filter.reviewed ? "page" : undefined}>All statuses</Link>
            <Link href={filteredTraceHref({ status: "failed", reviewed: undefined })} scroll={false}
              aria-current={filter.status === "failed" && !filter.reviewed ? "page" : undefined}>Failures</Link>
            <Link href={filteredTraceHref({ status: undefined, reviewed: "pending" })} scroll={false}
              aria-current={!filter.status && filter.reviewed === "pending" ? "page" : undefined}>Awaiting review</Link>
          </nav>
        }>
          <form method="get" className="ai-trace-filters" aria-label="Filter traces">
            <div className="ai-trace-search"><label htmlFor="ai-trace-id">Trace ID</label>
              <input id="ai-trace-id" type="search" name="id" maxLength={36} autoComplete="off"
                placeholder="Find by trace ID" defaultValue={id.slice(0, 36)} /></div>
            <div><label htmlFor="ai-trace-range">Time range</label><select id="ai-trace-range" name="range" defaultValue={filter.days ?? "all"}>
              <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="all">All time</option>
            </select></div>
            <div><label htmlFor="ai-trace-kind">Activity</label><select id="ai-trace-kind" name="kind" defaultValue={filter.kind ?? ""}>
              <option value="">All activities</option>
              {Object.entries(aiActivityKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
            </select></div>
            <div><label htmlFor="ai-trace-status">Status</label><select id="ai-trace-status" name="status" defaultValue={filter.status ?? ""}>
              <option value="">All statuses</option><option value="succeeded">Succeeded</option><option value="failed">Failed</option>
            </select></div>
            <div><label htmlFor="ai-trace-reviewed">Review</label><select id="ai-trace-reviewed" name="reviewed" defaultValue={filter.reviewed ?? ""}>
              <option value="">Any review</option><option value="pending">Awaiting review</option><option value="reviewed">Reviewed</option>
            </select></div>
            <div><label htmlFor="ai-trace-sort">Sort</label><select id="ai-trace-sort" name="sort" defaultValue={filter.sort ?? ""}>
              <option value="">Newest first</option><option value="slowest">Slowest first</option>
            </select></div>
            <button className="trace-control is-primary" type="submit">Apply filters</button>
          </form>
        </TraceFilters>
        {refinements.length > 0 && <div className="trace-refinements" aria-label="Active filters">
          {refinements.map(({ label, remove }) => <Link key={label} href={filteredTraceHref(remove)} scroll={false}
            aria-label={`Remove filter ${label}`}>{label}<span aria-hidden="true">×</span></Link>)}
          <Link href="/ai-activity" scroll={false}>Clear all</Link>
        </div>}
        {!validId && <p className="notice error" role="alert">Enter a full trace ID to search.</p>}
        <TraceTable data={data} href={explorerLink} />
      </> : chatLearning && <>
        <LearningEvaluation kind="chat" learning={chatLearning} chatModels={chatModels} suite={suite} />
        <ChatBenchmarkPanel actor={actor} suggested={chatLearning.focus?.reason ?? "accuracy"} suite={suite}
          evaluationCaseId={evaluationCaseId?.data} regressionRunId={regressionRunId?.data} regressionHistoryPage={regressionHistoryPage}
          regressionFilter={regressionFilter}
          suiteLink={(value) => `${explorerLink(currentPage, undefined, "evaluations", value)}#chat-benchmark-title`} />
        <LearningEvaluation kind="app_draft" learning={appDraftEvaluation(actor)} />
      </>}
    </div>
  </Shell>;
}
