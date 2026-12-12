"use client";

import { useEffect, useId, useRef, useState } from "react";
import { aiReviewReasons, type AiReviewReason, type ChatReplyRating } from "@/lib/ai-activity-types";

type ReplyReview = { initialScore: number | null; initialReason: AiReviewReason | null };

function Thumb({ down = false }: { down?: boolean }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <g transform={down ? "rotate(180 12 12)" : undefined}>
      <rect x="3" y="10" width="4" height="10" rx="1" />
      <path d="M7 11l4-7a2 2 0 0 1 2 2v4h5a2 2 0 0 1 2 2.4l-1.2 6A2 2 0 0 1 16.9 20H7" />
    </g>
  </svg>;
}

export function ChatReplyReview({ id, active }: { id: string; active: boolean }) {
  const [review, setReview] = useState<ReplyReview>();
  const [reason, setReason] = useState<AiReviewReason>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<{ vote: ChatReplyRating["vote"]; message: string }>();
  const lookup = useRef<AbortController>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const down = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const endpoint = `/api/ai-activity/${id}/review`;
  const score = review?.initialScore;
  const vote = score == null ? null : score >= 4 ? "up" : "down";

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    lookup.current = controller;
    async function load() {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const previous: ReplyReview = await response.json();
        if (!controller.signal.aborted) setReview(previous);
      } catch {
        // Feedback can still be submitted when the previous rating could not be loaded.
      }
    }
    void load();
    return () => controller.abort();
  }, [active, endpoint]);

  async function save(rating: ChatReplyRating) {
    if (saving) return;
    lookup.current?.abort();
    setError(undefined);
    setSaved(false);
    setSaving(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rating),
        signal: AbortSignal.timeout(8_000),
      });
      const result = await response.json();
      if (!response.ok) {
        setError({ vote: rating.vote, message: result.error ?? "Could not save feedback. Try again." });
        return;
      }
      setReview(result);
      setSaved(true);
      dialog.current?.close();
    } catch {
      setError({ vote: rating.vote, message: "Could not save feedback. Try again." });
    } finally {
      setSaving(false);
    }
  }

  return <>
    <div className="ai-chat-votes" role="group" aria-label="Rate reply">
      <button className="ai-chat-reply-button" type="button" aria-label="Helpful reply" title="Helpful reply"
        aria-pressed={vote === "up"} aria-disabled={saving} onClick={() => { if (vote !== "up") void save({ vote: "up" }); }}>
        <Thumb />
      </button>
      <button ref={down} className="ai-chat-reply-button" type="button" aria-label="Unhelpful reply" title="Unhelpful reply"
        aria-pressed={vote === "down"} aria-disabled={saving} aria-haspopup="dialog" onClick={() => {
          if (saving) return;
          setReason(vote === "down" ? review?.initialReason ?? undefined : undefined);
          setError(undefined);
          dialog.current?.showModal();
        }}>
        <Thumb down />
      </button>
    </div>
    <span className="sr-only" role="status">{saving ? "Saving feedback…" : saved ? "Feedback saved." : ""}</span>
    {error?.vote === "up" && <p className="ai-chat-feedback-error" role="alert">{error.message}</p>}
    <dialog ref={dialog} className="workspace-dialog ai-chat-dialog" aria-labelledby={titleId}
      onCancel={(event) => { if (saving) event.preventDefault(); }}
      onClose={() => { setError(undefined); down.current?.focus({ preventScroll: true }); }}>
      <div className="workspace-dialog-header">
        <h2 id={titleId}>What could be better?</h2>
        <button type="button" className="workspace-dialog-close" aria-label="Close feedback"
          aria-disabled={saving} onClick={() => { if (!saving) dialog.current?.close(); }}>×</button>
      </div>
      <form className="workspace-dialog-body" onSubmit={(event) => {
        event.preventDefault();
        if (reason) void save({ vote: "down", reason });
      }}>
        <fieldset className="ai-chat-review-reasons" disabled={saving}>
          <legend>Choose the main issue with this reply.</legend>
          {Object.entries(aiReviewReasons).map(([value, label]) => <label key={value}>
            <input type="radio" name="reason" value={value} checked={reason === value}
              onChange={() => setReason(value as AiReviewReason)} required />
            {label}
          </label>)}
        </fieldset>
        {error?.vote === "down" && <p className="ai-chat-feedback-error" role="alert">{error.message}</p>}
        <div className="ai-chat-dialog-actions">
          <button type="button" className="button button-secondary" aria-disabled={saving}
            onClick={() => { if (!saving) dialog.current?.close(); }}>Cancel</button>
          <button type="submit" className="button button-primary" aria-disabled={saving || !reason}>
            {saving ? "Saving…" : "Send feedback"}
          </button>
        </div>
      </form>
    </dialog>
  </>;
}
