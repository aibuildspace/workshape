import type { AiTraceSpan } from "@/lib/ai-activity-types";

type SpanTiming = Pick<AiTraceSpan, "offsetMs" | "durationMs">;
export type TimelineWindow = { startMs: number; endMs: number };

function timelineStep(windowMs: number) {
  const preferredStep = Math.max(1, windowMs / 5);
  const magnitude = 10 ** Math.floor(Math.log10(preferredStep));
  return ([1, 2, 5, 10].find((step) => step * magnitude >= preferredStep) ?? 10) * magnitude;
}

export function traceTimeline(spans: readonly SpanTiming[], zoomed?: SpanTiming) {
  const elapsedMs = spans.reduce((end, { offsetMs, durationMs }) => Math.max(end, offsetMs + durationMs), 1);
  if (zoomed) {
    const width = Math.min(elapsedMs, Math.max(5, zoomed.durationMs));
    const padding = Math.floor((width - zoomed.durationMs) / 2);
    const startMs = Math.min(elapsedMs - width, Math.max(0, zoomed.offsetMs - padding));
    const endMs = startMs + width;
    const step = timelineStep(width);
    const ticks = [startMs];
    const minSpacing = Math.min(step, Math.max(1, width / 5));
    for (let tick = Math.ceil(startMs / step) * step; tick < endMs; tick += step) {
      if (tick - startMs >= minSpacing && endMs - tick >= minSpacing) ticks.push(tick);
    }
    return { startMs, endMs, ticks: [...ticks, endMs] };
  }
  const stepMs = timelineStep(elapsedMs);
  const steps = Math.ceil(elapsedMs / stepMs);
  return { startMs: 0, endMs: steps * stepMs, ticks: Array.from({ length: steps + 1 }, (_, index) => index * stepMs) };
}

export function clipTimelineSpan(span: SpanTiming, timeWindow: TimelineWindow): SpanTiming | null {
  if (span.durationMs === 0) return span.offsetMs >= timeWindow.startMs && span.offsetMs <= timeWindow.endMs ? span : null;
  const start = Math.max(span.offsetMs, timeWindow.startMs);
  const end = Math.min(span.offsetMs + span.durationMs, timeWindow.endMs);
  return end > start ? { offsetMs: start, durationMs: end - start } : null;
}

export function timelinePercent(ms: number, { startMs, endMs }: TimelineWindow) {
  return 100 * (ms - startMs) / (endMs - startMs);
}

export function traceSpanPath(byId: ReadonlyMap<number, { id: number; parentId: number }>, id: number) {
  const path = new Set<number>();
  let span = byId.get(id);
  while (span && !path.has(span.id)) {
    path.add(span.id);
    span = byId.get(span.parentId);
  }
  return path;
}

export function spanTimeOutsideChildren(parent: SpanTiming, children: readonly SpanTiming[]) {
  const parentEnd = parent.offsetMs + parent.durationMs;
  const covered = children.map(({ offsetMs, durationMs }) => ({
    start: Math.max(parent.offsetMs, offsetMs),
    end: Math.min(parentEnd, offsetMs + durationMs),
  })).filter(({ start, end }) => end > start).sort((a, b) => a.start - b.start);
  const ranges: SpanTiming[] = [];
  let cursor = parent.offsetMs;
  for (const { start, end } of covered) {
    if (start > cursor) ranges.push({ offsetMs: cursor, durationMs: start - cursor });
    cursor = Math.max(cursor, end);
  }
  if (cursor < parentEnd) ranges.push({ offsetMs: cursor, durationMs: parentEnd - cursor });
  return ranges;
}

export function traceTimingBreakdown(durationMs: number, spans: readonly AiTraceSpan[]) {
  const calls = spans.filter(({ kind }) => kind === "provider");
  if (!calls.length) return null;
  const outsideProviderMs = spanTimeOutsideChildren({ offsetMs: 0, durationMs }, calls)
    .reduce((total, range) => total + range.durationMs, 0);
  return { providerMs: durationMs - outsideProviderMs, outsideProviderMs };
}
