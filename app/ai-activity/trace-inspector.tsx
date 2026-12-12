"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AiActivityReview } from "@/components/ai-activity-review";
import { OpenChatTurnButton, useChatTurnMessages } from "@/components/ai-sidebar";
import type { AiActivity } from "@/lib/ai-activity";
import type { ChatEvaluationCaseRef } from "@/lib/ai-chat-evaluation-case";
import { aiReviewReasons, appDraftChecks, chatCheckNames, type ChatChecks } from "@/lib/ai-activity-types";
import { chatCheckScore, date, duration, number, traceStatus, traceTitle } from "./display";
import { displaySpans, spanStatus, TraceHierarchy, type DisplaySpan, type TraceLayout } from "./trace-hierarchy";
import { traceFailureTarget } from "./trace-failure";
import { traceSpanPath, traceTimingBreakdown } from "./trace-timeline";
import { TraceEvaluationCase } from "./trace-evaluation-case";

function TraceJsonDetail({ row, span, parent, linked }: { row: AiActivity; span: DisplaySpan; parent?: DisplaySpan; linked: boolean }) {
  const [view, setView] = useState<"span" | "chat" | null>(() => linked || span.status === "failed" ? "span" : null);
  const [copyStatus, setCopyStatus] = useState("");
  const [manualLink, setManualLink] = useState("");
  const linkField = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!manualLink) return;
    linkField.current?.focus();
    linkField.current?.select();
  }, [manualLink]);
  const messages = useChatTurnMessages(row.chatTurnId);
  const showChat = view === "chat" || (view === null && span.kind === "operation" && messages.length > 0);
  const call = span.provider;
  const spanJson = {
    traceId: row.id,
    traceTitle: traceTitle(row),
    chatTurn: row.chatTurn ?? undefined,
    spanId: span.id,
    parentSpanId: parent?.id ?? null,
    name: span.label,
    parentName: parent?.label,
    kind: span.kind,
    status: span.status,
    statusDetail: spanStatus(row, span),
    offsetMs: span.offsetMs,
    durationMs: span.durationMs,
    ...(span.kind === "operation" ? {
      activity: row.kind,
      requestedModel: row.model,
      startedAt: row.startedAt,
      finishedAt: row.createdAt,
      errorCategory: row.errorCategory,
      promptVersion: row.promptVersion ?? undefined,
      promptPilotEventId: row.promptPilotEventId ?? undefined,
      guidance: row.guidance ?? undefined,
      chatChecks: row.chatChecks ?? undefined,
    } : {}),
    draftCheck: span.kind === "check_draft" || span.kind === "operation" ? row.draftCheck ?? undefined : undefined,
    provider: call ? {
      name: "openai",
      responseModel: call.responseModel,
      inputTokens: call.inputTokens,
      outputTokens: call.outputTokens,
      finishReason: call.finishReason,
      httpStatus: call.httpStatus,
      failure: call.failure,
    } : undefined,
  };
  const json = showChat && messages.length === 0 ? null : JSON.stringify(showChat ? {
    traceId: row.id,
    chatTurn: row.chatTurn,
    messages,
  } : spanJson, null, 2);

  async function copyJson() {
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      setCopyStatus("JSON copied.");
    } catch {
      setCopyStatus("Select the JSON text to copy it.");
    }
  }

  async function copySpanLink() {
    const link = new URL("/ai-activity", window.location.origin);
    link.searchParams.set("trace", row.id);
    link.searchParams.set("span", String(span.id));
    try {
      await navigator.clipboard.writeText(link.href);
      setManualLink("");
      setCopyStatus("Span link copied.");
    } catch {
      setManualLink(link.href);
      linkField.current?.focus();
      linkField.current?.select();
      setCopyStatus("Copy the selected link.");
    }
  }

  function selectView(next: "span" | "chat") {
    setView(next);
    setCopyStatus("");
  }

  return <section className="trace-json-detail" aria-labelledby="trace-json-title">
    <header>
      <div><h3 id="trace-json-title" tabIndex={-1}>JSON detail</h3>
        <p aria-live="polite">{showChat ? "Chat turn from this browser tab" : span.label}</p></div>
      <div className="trace-json-actions">
        <button className="trace-control" type="button" onClick={copySpanLink}>Copy span link</button>
        {json && <button className="trace-control" type="button" onClick={copyJson}>
          {showChat ? "Copy chat JSON" : "Copy span JSON"}
        </button>}
      </div>
    </header>
    {manualLink && <label className="trace-link-field">Span link
      <input className="trace-mono" ref={linkField} value={manualLink} readOnly onFocus={(event) => event.currentTarget.select()} />
    </label>}
    {span.status === "failed" && <div className="trace-json-failure">
      <strong>{spanStatus(row, span)}</strong>
      {call?.httpStatus && <span>OpenAI returned HTTP {call.httpStatus}.</span>}
      {span.kind === "validate_output" && <span>The response failed structured output validation.</span>}
    </div>}
    {row.kind === "chat" && <div className="trace-span-view trace-json-switch" role="group" aria-label="JSON view">
      <button type="button" aria-pressed={!showChat} onClick={() => selectView("span")}>Span JSON</button>
      <button type="button" aria-pressed={showChat} onClick={() => selectView("chat")}>Chat JSON</button>
    </div>}
    {json ? <pre aria-label={showChat ? "Chat turn JSON" : "Selected span JSON"} tabIndex={0}><code>{json}</code></pre> :
      <p className="trace-json-empty">{row.chatTurnId
        ? "Open this trace in the tab where you sent the message to see the chat JSON."
        : "Send a new message in Ask Workshape to create a trace with a linked chat turn."}</p>}
    <p className="trace-inspector-note" role="status">{copyStatus}</p>
  </section>;
}

function TraceChecks({ row, pilotEvidenceHref }: { row: AiActivity; pilotEvidenceHref?: string }) {
  const chatScore = row.chatChecks && chatCheckScore(row.chatChecks);
  return <section className="trace-checks" aria-labelledby="trace-checks-title">
    <div className="trace-checks-heading">
      <h3 id="trace-checks-title">Automatic checks</h3>
      {chatScore && <span>{chatScore.passed} of {chatScore.total} passed</span>}
    </div>
    {row.chatChecks ? <ul className="trace-checks-list">
      {(Object.entries(row.chatChecks) as [keyof ChatChecks, ChatChecks[keyof ChatChecks]][]).map(([name, result]) =>
        <li key={name}><span>{chatCheckNames[name]}</span>
          <span className={`trace-check-result is-${result}`}>
            {result === "passed" ? "Passed" : result === "failed" ? "Failed" : "Skipped"}
          </span></li>)}
    </ul> : row.draftCheck && <p className="trace-inspector-note">{appDraftChecks[row.draftCheck]}</p>}
    {row.promptVersion && <p className="trace-inspector-note">
      {row.promptPilotEventId ? "Prompt pilot" : row.guidance ? `Feedback guidance · ${aiReviewReasons[row.guidance]}` : "Standard prompt"} · {row.promptVersion}
    </p>}
    {pilotEvidenceHref && <Link className="ai-inline-trace-link" href={pilotEvidenceHref}>Open prompt approval evidence</Link>}
  </section>;
}

export function TraceInspector({ row, back, backToEvaluations, initialEvaluation, evaluationCase, linkedSpanId, unavailableSpanLink, pilotEvidenceHref }: {
  row: AiActivity; back: string; backToEvaluations?: boolean; initialEvaluation?: boolean;
  evaluationCase?: ChatEvaluationCaseRef; linkedSpanId: number | null; unavailableSpanLink: boolean;
  pilotEvidenceHref?: string;
}) {
  const [selected, setSelected] = useState(linkedSpanId ?? 0);
  const hasChecks = Boolean(row.chatChecks || row.draftCheck);
  const showEvaluations = hasChecks || row.status === "succeeded" || row.kind === "chat";
  const [view, setView] = useState<"spans" | "review">(initialEvaluation && showEvaluations ? "review" : "spans");
  const [layout, setLayout] = useState<TraceLayout>(() => row.hasSpanTiming && row.spans.length > 0 ? "waterfall" : "tree");
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set());
  const [zoomedSpanId, setZoomedSpanId] = useState<number | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: number } | undefined>(() =>
    linkedSpanId === null ? undefined : { id: linkedSpanId });
  const [copyStatus, setCopyStatus] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useRef<HTMLInputElement>(null);
  const spanPanel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (linkedSpanId === null) heading.current?.focus(); }, [linkedSpanId]);
  useEffect(() => {
    if (!focusRequest) return;
    const target = spanPanel.current?.querySelector<HTMLButtonElement>(`[data-span-select="${focusRequest.id}"]`);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [focusRequest]);
  const spans = displaySpans(row);
  const active = spans.find(({ id }) => id === selected) ?? spans[0];
  const parent = spans.find(({ id }) => id === active.parentId);
  const failure = traceFailureTarget(spans, row.errorCategory);
  const timing = traceTimingBreakdown(row.durationMs, row.spans);

  async function copyId() {
    try {
      await navigator.clipboard.writeText(row.id);
      setCopyStatus("Trace ID copied.");
    } catch {
      id.current?.select();
      setCopyStatus("Trace ID selected. Use your device’s copy command.");
    }
  }

  function jumpToFailure() {
    if (!failure) return;
    const path = traceSpanPath(new Map(spans.map((span) => [span.id, span])), failure.id);
    setCollapsed((previous) => new Set([...previous].filter((id) => !path.has(id))));
    setZoomedSpanId(null);
    setSelected(failure.id);
    setView("spans");
    setFocusRequest({ id: failure.id });
  }

  return <aside className="trace-inspector" aria-labelledby="trace-inspector-title">
    <header className="trace-inspector-header">
      <div>
        <h2 id="trace-inspector-title" ref={heading} tabIndex={-1}>{traceTitle(row)}</h2>
        <div className="trace-inspector-meta">
          <span className={`ai-trace-status is-${row.status}`}>{traceStatus(row)}</span>
          <span className="trace-mono">{duration(row.durationMs)}</span>
          <time dateTime={row.createdAt}>{date(row.createdAt)}</time>
        </div>
      </div>
      <div className="trace-inspector-actions">
        {failure && <button className="trace-control trace-failure-jump" type="button" onClick={jumpToFailure}>
          Jump to failure
        </button>}
        <OpenChatTurnButton turnId={row.chatTurnId} />
        <Link href={back} className="trace-control">← {backToEvaluations ? "Back to evaluations" : "Back to traces"}</Link>
      </div>
    </header>
    <div className="trace-identifier">
      <label htmlFor="selected-trace-id">Trace ID</label>
      <input id="selected-trace-id" ref={id} className="trace-mono" readOnly value={row.id} />
      <button className="trace-control" type="button" onClick={copyId}>{copyStatus === "Trace ID copied." ? "Copied" : "Copy ID"}</button>
      <span className="sr-only" role="status">{copyStatus}</span>
    </div>
    {timing && <section className="trace-timing-breakdown" aria-label="Trace timing breakdown">
      <dl>
        <div><dt>Provider time</dt><dd className="trace-mono">{number.format(timing.providerMs)} ms</dd></div>
        <div><dt>Outside provider calls</dt><dd className="trace-mono">{number.format(timing.outsideProviderMs)} ms</dd></div>
      </dl>
      {row.durationMs > 0 && <div className="trace-timing-track" aria-hidden="true">
        <span style={{ width: `${100 * timing.providerMs / row.durationMs}%` }} />
      </div>}
    </section>}
    {unavailableSpanLink && <p className="trace-span-link-note">The linked span is unavailable. Showing the trace overview.</p>}
    {showEvaluations && <div className="trace-inspector-tabs" role="group" aria-label="Inspector view">
      <button type="button" aria-pressed={view === "spans"} aria-controls="trace-spans-view" onClick={() => setView("spans")}>Spans</button>
      <button type="button" aria-pressed={view === "review"} aria-controls="trace-review-view" onClick={() => setView("review")}>
        Evaluations{row.reviewScore !== null && <span className="trace-mono">{row.reviewScore}/5</span>}
      </button>
    </div>}
    <div id="trace-spans-view" ref={spanPanel} className={`trace-inspector-body trace-span-layout is-${layout}`} hidden={view !== "spans"}>
      <TraceHierarchy row={row} spans={spans} selected={active.id} onSelect={setSelected} layout={layout} onLayoutChange={setLayout}
        collapsed={collapsed} onCollapsedChange={setCollapsed} zoomedSpanId={zoomedSpanId} onZoomChange={setZoomedSpanId} />
      <TraceJsonDetail key={active.id} row={row} span={active} parent={parent} linked={active.id === linkedSpanId} />
    </div>
    {showEvaluations && <div id="trace-review-view" className="trace-inspector-body trace-review"
      hidden={view !== "review"}>
      {(hasChecks || row.promptPilotEventId) && <TraceChecks row={row} pilotEvidenceHref={pilotEvidenceHref} />}
      {row.status === "succeeded" && <section aria-labelledby="trace-review-title">
        <h3 id="trace-review-title">Quality review</h3>
        <p className="trace-inspector-note">Review the original result against the task and the information it had available.</p>
        {row.reviewScore !== null && row.reviewCriteria === null &&
          <p className="trace-inspector-note">This score predates the current rubric. Save again to apply it.</p>}
        <AiActivityReview id={row.id} initialScore={row.reviewScore} initialOutcome={row.reviewOutcome}
          initialReason={row.reviewReason} initialCriteria={row.reviewCriteria} />
      </section>}
      {row.kind === "chat" && <TraceEvaluationCase traceId={row.id} existing={evaluationCase} />}
    </div>}
  </aside>;
}
