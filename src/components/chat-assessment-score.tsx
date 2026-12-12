"use client";

import { useId, useRef } from "react";

export function ChatAssessmentScore({ score, label, title, reason, calibrated = false }: {
  score: 1 | 2 | 3;
  label: string;
  title: string;
  reason: string | null;
  calibrated?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const scoreLabel = `${score} of 3 stars`;
  const stars = <span className="ai-chat-stars" aria-hidden="true">{"★".repeat(score)}{"☆".repeat(3 - score)}</span>;

  return <>
    <button ref={trigger} type="button" className="ai-chat-reply-button ai-chat-assessment-button"
      aria-label={`${title}, ${scoreLabel}. See why`} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>
      {stars}<span>{label}</span>
    </button>
    <dialog ref={dialog} className="workspace-dialog ai-chat-dialog" aria-labelledby={titleId}
      onClose={() => trigger.current?.focus({ preventScroll: true })}>
      <div className="workspace-dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="workspace-dialog-close" aria-label="Close AI score"
          onClick={() => dialog.current?.close()}>×</button>
      </div>
      <div className="workspace-dialog-body ai-chat-assessment-explanation">
        <p>{stars}<strong>{scoreLabel}</strong></p>
        <p>{reason ?? "Jev did not return a specific reason for this score."}</p>
        <p className="muted">{calibrated ? "Scored by Jev with Workshape calibration" : "Scored by Jev"}</p>
      </div>
    </dialog>
  </>;
}
