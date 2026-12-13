"use client";

import { useEffect, useRef } from "react";

export function ChatFind({ query, selected, total, onChange, onStep, onClose }: {
  query: string; selected: number; total: number; onChange: (query: string) => void; onStep: (step: number) => void; onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  return <section id="chat-find-panel" className="chat-find" aria-label="Find in conversation" onKeyDown={(event) => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); }
  }}>
    <label className="sr-only" htmlFor="chat-find-input">Find in conversation</label>
    <input ref={input} id="chat-find-input" type="search" maxLength={200} value={query} placeholder="Find in this conversation…"
      aria-describedby="chat-find-status" onChange={(event) => onChange(event.target.value)} onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); onStep(event.shiftKey ? -1 : 1); }
      }} />
    <button type="button" aria-label="Close conversation search" title="Close search (Esc)" onClick={onClose}>×</button>
    <small id="chat-find-status" role="status">{query.trim() ? total ? `${selected + 1} of ${total} matching ${total === 1 ? "message" : "messages"}` : "No matching messages" : "Search message text in this conversation"}</small>
    <div className="chat-find-steps">
      <button type="button" aria-label="Previous matching message" title="Previous match (Shift + Enter)" disabled={!total} onClick={() => onStep(-1)}>↑</button>
      <button type="button" aria-label="Next matching message" title="Next match (Enter)" disabled={!total} onClick={() => onStep(1)}>↓</button>
    </div>
  </section>;
}
