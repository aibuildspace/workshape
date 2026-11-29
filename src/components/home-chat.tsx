"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type ChatAnswer = { answer: string; links: { id: string; name: string }[]; showWorkQueue?: boolean; providerUnavailable?: boolean;
  createProcessDescription?: string | null };
type Message = { role: "user" | "assistant"; content: string; result?: ChatAnswer };

export function HomeChat({ actorId, canCreate, aiConfigured }: { actorId: string; canCreate: boolean; aiConfigured: boolean }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight; }, [messages, pending]);

  function startFresh() {
    setMessages([]);
    setDraft("");
    setError("");
    inputRef.current?.focus();
  }

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || pending) return;
    setError("");
    setPending(true);
    try {
      const history = [...messages.map(({ role, content }) => ({ role, content })),
        { role: "user" as const, content: question }].slice(-8);
      const response = await fetch("/api/home-chat", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history }) });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setError(typeof result?.error === "string" ? result.error : "Form search is unavailable. Try again.");
        return;
      }
      const result: ChatAnswer = await response.json();
      setMessages((current) => [...current, { role: "user", content: question },
        { role: "assistant", content: result.answer, result }]);
      setDraft("");
    } catch {
      setError("Form search is unavailable. Try again.");
    } finally {
      setPending(false);
    }
  }

  return <section className={`home-chat${messages.length || pending ? " has-messages" : ""}`} aria-labelledby="home-chat-title">
    <h2 className="sr-only" id="home-chat-title">Ask Workshape</h2>
    {(messages.length > 0 || pending) && <div className="home-chat-body" ref={bodyRef}>
      <ol className="home-chat-messages" aria-live="polite" aria-relevant="additions">{messages.map((message, index) => <li
        key={index} className={`home-chat-message home-chat-${message.role}`}>
        <strong>{message.role === "user" ? "You" : "Workshape"}</strong><p>{message.content}</p>
        {message.result?.providerUnavailable && <small className="muted">AI is unavailable. Showing catalog results.</small>}
        {message.result?.links.length ? <ul>{message.result.links.map((link) => <li key={link.id}>
          <Link className="text-link" href={`/processes/${link.id}/request?from=home`}>{link.name} <span aria-hidden="true">→</span></Link>
        </li>)}</ul> : null}
        {message.result?.showWorkQueue && <Link className="text-link" href="/work">Open work queue <span aria-hidden="true">→</span></Link>}
        {canCreate && message.result?.createProcessDescription && <Link className="text-link" href="/processes/new?start=ai" onClick={() => {
          try { sessionStorage.setItem(`workshape-ai-draft:${actorId}`, message.result?.createProcessDescription ?? ""); }
          catch { /* The editor remains available for manual entry. */ }
        }}>Open AI app draft <span aria-hidden="true">→</span></Link>}
      </li>)}</ol>
      {pending && <>
        <div className="home-chat-message home-chat-user home-chat-pending"><p>{draft}</p></div>
        <p className="home-chat-thinking" role="status">Finding a process…</p>
      </>}
    </div>}
    <form ref={formRef} className="home-chat-form" onSubmit={send}>
      <label htmlFor="home-chat-input">Find an app or ask a question</label>
        <textarea ref={inputRef} id="home-chat-input" rows={2} maxLength={1000} value={draft}
          onChange={(event) => { setDraft(event.target.value); if (error) setError(""); }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (draft.trim() && !pending) formRef.current?.requestSubmit();
            }
          }}
          placeholder="For example, request leave or check a process"
          aria-describedby="home-chat-search-mode" disabled={pending} required />
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="home-chat-submit">
        <small id="home-chat-search-mode">{aiConfigured ? "Find a published app or ask how a process works." : "Searches published apps by name and purpose."}</small>
        {messages.length > 0 && <button className="button button-text home-chat-fresh" type="button" onClick={startFresh}
          disabled={pending}>New chat</button>}
        <button className="button button-primary" disabled={pending || !draft.trim()}>
          {pending ? "Sending…" : "Send"}</button>
      </div>
    </form>
  </section>;
}
