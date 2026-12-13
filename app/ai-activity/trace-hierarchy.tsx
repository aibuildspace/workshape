"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import type { AiActivity } from "@/lib/ai-activity";
import { aiSpanNames, appDraftChecks, type AiTraceSpan } from "@/lib/ai-activity-types";
import { duration, number, traceStatus } from "./display";
import { clipTimelineSpan, spanTimeOutsideChildren, timelinePercent, traceSpanPath, traceTimeline, type TimelineWindow } from "./trace-timeline";
import { traceValidationMessage } from "./trace-failure";

export type DisplaySpan = (AiTraceSpan | (Omit<AiTraceSpan, "kind"> & { kind: "operation" })) & { label: string };
export type TraceLayout = "tree" | "waterfall";

export function displaySpans(row: AiActivity): DisplaySpan[] {
  const providerCount = row.spans.filter(({ kind }) => kind === "provider").length;
  let providerIndex = 0;
  return [
    { id: 0, parentId: -1, kind: "operation", label: "Workshape operation",
      offsetMs: 0, durationMs: row.durationMs, status: row.status },
    ...row.spans.map((span) => ({
      ...span,
      label: span.kind === "provider" && providerCount > 1 ?
        `${aiSpanNames.provider} ${++providerIndex}` : aiSpanNames[span.kind],
    })),
  ];
}

export function spanStatus(row: AiActivity, span: DisplaySpan) {
  if (span.kind === "operation") return traceStatus(row);
  if (span.provider?.failure === "timeout") return "Timed out";
  if (span.provider?.failure === "cancelled") return "Cancelled";
  if (span.kind === "provider") return span.status === "succeeded" ? "Response received" : "Request failed";
  if (span.kind === "check_draft" && row.draftCheck) return appDraftChecks[row.draftCheck];
  return span.status === "succeeded" ? "Completed" : "Failed";
}

function WaterfallLinks({ spans, selected, timeWindow }: { spans: DisplaySpan[]; selected: number; timeWindow: TimelineWindow }) {
  const positions = new Map(spans.map((span, row) => [span.id, { ...span, row }]));
  const selectedPath = traceSpanPath(positions, selected);

  return <div className="trace-timeline-links" aria-hidden="true">
    {spans.map((span, row) => {
      const parent = positions.get(span.parentId);
      if (!parent || parent.offsetMs < timeWindow.startMs || parent.offsetMs > timeWindow.endMs ||
        span.offsetMs < timeWindow.startMs || span.offsetMs > timeWindow.endMs) return null;
      const from = timelinePercent(parent.offsetMs, timeWindow);
      const to = timelinePercent(span.offsetMs, timeWindow);
      return <div className="trace-timeline-link" key={span.id}
        data-active={selectedPath.has(span.id) || parent.id === selected}
        style={{
          "--link-from": `${from}%`, "--link-to": `${to}%`,
          "--link-left": `${Math.min(from, to)}%`, "--link-width": `${Math.abs(to - from)}%`,
          "--link-first-row": parent.row + 0.5, "--link-last-row": row + 0.5,
        } as CSSProperties}>
        <span className="trace-link-stem" />
        <span className="trace-link-branch" />
        <span className="trace-link-arrow" />
      </div>;
    })}
  </div>;
}

export function TraceHierarchy({ row, spans, selected, onSelect, layout, onLayoutChange, collapsed, onCollapsedChange,
  zoomedSpanId, onZoomChange }: {
  row: AiActivity; spans: DisplaySpan[]; selected: number; onSelect: (id: number) => void;
  layout: TraceLayout; onLayoutChange: (layout: TraceLayout) => void;
  collapsed: ReadonlySet<number>; onCollapsedChange: (collapsed: ReadonlySet<number>) => void;
  zoomedSpanId: number | null; onZoomChange: (id: number | null) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const zoomButton = useRef<HTMLButtonElement>(null);
  const waterfall = layout === "waterfall";
  const childrenByParent = new Map<number, DisplaySpan[]>();
  const byId = new Map(spans.map((span) => [span.id, span]));
  const zoomed = zoomedSpanId === null ? undefined : byId.get(zoomedSpanId);
  const timeWindow = traceTimeline(spans, zoomed);
  const tickUnit = !zoomed && timeWindow.endMs >= 1000 ? 1000 : 1;
  const tickSuffix = tickUnit === 1000 ? "s" : "ms";
  useEffect(() => { if (scroller.current) scroller.current.scrollLeft = 0; }, [zoomedSpanId]);
  for (const span of spans) {
    const siblings = childrenByParent.get(span.parentId);
    if (siblings) siblings.push(span);
    else childrenByParent.set(span.parentId, [span]);
  }
  const visibleSpans: DisplaySpan[] = [];

  function toggleBranch(span: DisplaySpan) {
    const next = new Set(collapsed);
    if (next.has(span.id)) {
      next.delete(span.id);
    } else {
      next.add(span.id);
      if (traceSpanPath(byId, selected).has(span.id)) onSelect(span.id);
      if (zoomed && zoomed.id !== span.id && traceSpanPath(byId, zoomed.id).has(span.id)) onZoomChange(null);
    }
    onCollapsedChange(next);
  }

  function renderList(parent: number, depth: number, visible = true) {
    const branches = childrenByParent.get(parent);
    if (!branches) return null;
    const showChildren = visible && !collapsed.has(parent);
    return <ul className="trace-spans" role="list" id={`span-children-${parent}`} hidden={collapsed.has(parent)}>
      {branches.map((span) => {
        if (waterfall && showChildren) visibleSpans.push(span);
        const children = childrenByParent.get(span.id);
        const hasChildren = Boolean(children?.length);
        const expanded = hasChildren && !collapsed.has(span.id);
        const ownTime = waterfall && children ? spanTimeOutsideChildren(span, children) : [];
        const bar = waterfall ? clipTimelineSpan(span, timeWindow) : null;
        let description = `${span.label}, ${spanStatus(row, span)}, starts at ${number.format(span.offsetMs)} ms, ` +
          `ends at ${number.format(span.offsetMs + span.durationMs)} ms, duration ${number.format(span.durationMs)} ms`;
        const parentSpan = byId.get(span.parentId);
        if (waterfall && parentSpan) description += `, child of ${parentSpan.label}`;
        if (waterfall && hasChildren) {
          const ownMs = ownTime.reduce((total, range) => total + range.durationMs, 0);
          description += `, ${number.format(ownMs)} ms outside child spans`;
        }
        return <li key={span.id}>
          <div className={`trace-span-row is-${span.kind}`} data-selected={selected === span.id}
            style={{ "--span-depth": depth } as CSSProperties}>
            <div className="trace-span-node">
              {hasChildren ? <button className="trace-span-toggle" type="button"
                aria-label={`${expanded ? "Collapse" : "Expand"} ${span.label}`}
                aria-expanded={expanded} aria-controls={`span-children-${span.id}`}
                onClick={() => toggleBranch(span)} /> : <span className="trace-span-toggle-space" aria-hidden="true" />}
              <button type="button" className="trace-span-select" data-span-select={span.id} aria-label={description}
                title={description} aria-pressed={selected === span.id} onClick={() => onSelect(span.id)}>
                <span aria-hidden="true" className={`trace-span-marker is-${span.status}`} />
                <span className="trace-span-caption">
                  <span className="trace-span-name">{span.label}</span>
                  {waterfall && <small className="trace-mono trace-span-time">
                    {duration(span.durationMs)}{span.status === "failed" && ` · ${spanStatus(row, span)}`}
                  </small>}
                </span>
              </button>
            </div>
            {waterfall ? <div className="trace-span-lane" aria-hidden="true" title={description} onClick={() => onSelect(span.id)}>
              {bar && <span className={`trace-span-bar is-${span.status}${hasChildren ? " is-parent" : ""}${span.durationMs === 0 ? " is-point" : ""}`}
                data-clipped-start={bar.offsetMs > span.offsetMs}
                data-clipped-end={bar.offsetMs + bar.durationMs < span.offsetMs + span.durationMs} style={{
                left: `${timelinePercent(bar.offsetMs, timeWindow)}%`, width: `${100 * bar.durationMs / (timeWindow.endMs - timeWindow.startMs)}%`,
              }}>
                {ownTime.map((range) => clipTimelineSpan(range, timeWindow)).map((range) => range && <span className="trace-span-own-time"
                  key={range.offsetMs} style={{
                    left: `${100 * (range.offsetMs - bar.offsetMs) / bar.durationMs}%`, width: `${100 * range.durationMs / bar.durationMs}%`,
                  }} />)}
              </span>}
            </div> : <span className="trace-mono trace-span-duration">{duration(span.durationMs)}</span>}
          </div>
          {hasChildren && renderList(span.id, depth + 1, showChildren)}
        </li>;
      })}
    </ul>;
  }

  const spanList = renderList(-1, 0);
  return <section className="trace-span-hierarchy" aria-labelledby="trace-waterfall-title">
    <header className="trace-waterfall-heading">
      <div><h3 id="trace-waterfall-title">{waterfall ? "Span timeline" : "Span hierarchy"}</h3><span>{spans.length} {spans.length === 1 ? "span" : "spans"}</span></div>
      <div className="trace-span-view" role="group" aria-label="Span layout">
        <button type="button" aria-pressed={waterfall} onClick={() => onLayoutChange("waterfall")}>Waterfall</button>
        <button type="button" aria-pressed={!waterfall} onClick={() => onLayoutChange("tree")}>Tree</button>
      </div>
      <a href="#trace-json-title" className="trace-json-jump">JSON detail ↓</a>
    </header>
    {waterfall && <div className="trace-timeline-controls">
      <button className="trace-control" type="button" ref={zoomButton} aria-disabled={selected === 0 || selected === zoomedSpanId}
        onClick={() => { if (selected !== 0 && selected !== zoomedSpanId) onZoomChange(selected); }}
        title="Focus the timeline on the selected span">Zoom to span</button>
      {zoomed && <button className="trace-control" type="button" onClick={() => {
        onZoomChange(null);
        zoomButton.current?.focus();
      }}>Reset zoom</button>}
      <span className="trace-inspector-note" role="status">
        {zoomed && `${zoomed.label} · ${number.format(timeWindow.startMs)}–${number.format(timeWindow.endMs)} ms`}
      </span>
    </div>}
    {waterfall && spans.length > 1 && <div className="trace-timeline-legend">
      <span><i className="trace-legend-outline" aria-hidden="true" /> Span lifetime</span>
      <span><i className="trace-legend-solid" aria-hidden="true" /> Time outside child spans</span>
      <span><i className="trace-legend-link" aria-hidden="true" /> Parent → child</span>
    </div>}
    {waterfall && <p className="trace-timeline-scroll-hint">Scroll sideways to see later spans.</p>}
    {waterfall ? <div className="trace-waterfall is-waterfall" ref={scroller} role="region" aria-label="Span timing waterfall" tabIndex={0}>
      <div className="trace-timeline-sheet">
        <div className="trace-waterfall-axis" aria-hidden="true">
          <span>Span</span>
          <div className="trace-timeline-ruler">
            <span>{zoomed ? "Elapsed time (ms)" : "Elapsed time"}</span>
            <div className="trace-timeline-ticks">
              {timeWindow.ticks.map((tick) => <div key={tick} className="trace-timeline-tick" style={{ left: `${timelinePercent(tick, timeWindow)}%` }}>
                <span className="trace-mono">{number.format(tick / tickUnit)}{zoomed ? "" : ` ${tickSuffix}`}</span>
              </div>)}
            </div>
          </div>
        </div>
        <div className="trace-timeline-rows">
          {spanList}
          <div className="trace-timeline-grid" aria-hidden="true">
            {timeWindow.ticks.map((tick) => <span key={tick} style={{ left: `${timelinePercent(tick, timeWindow)}%` }} />)}
          </div>
          <WaterfallLinks spans={visibleSpans} selected={selected} timeWindow={timeWindow} />
        </div>
      </div>
    </div> : <div className="trace-waterfall is-tree">
      <div className="trace-waterfall-axis" aria-hidden="true">
        <span>Span</span>
        <span>Duration</span>
      </div>
      {spanList}
    </div>}
    {!row.hasSpanTiming && <p className="trace-inspector-note">This trace predates span timing.</p>}
    {row.hasSpanTiming && !row.spans.some(({ kind }) => kind === "provider") &&
      <p className="trace-inspector-note">No provider request was recorded.</p>}
    {row.errorCategory === "validation" && <p className="trace-inspector-note is-error">{traceValidationMessage(row)}</p>}
  </section>;
}
