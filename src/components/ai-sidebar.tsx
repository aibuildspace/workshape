"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type Message = { role: "user" | "assistant"; content: string; links?: { id: string; name: string }[];
  createProcessDescription?: string; providerUnavailable?: boolean; showWorkQueue?: boolean };

export function AiSidebar({ actorId, canCreate }: { actorId: string; canCreate: boolean }) {
  const pathname = usePathname();
  const storageKey = `workshape-ai-sidebar:${actorId}`;
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as { open?: boolean; messages?: Message[]; draft?: string } | null;
      if (saved) { setOpen(saved.open === true); setMessages(Array.isArray(saved.messages) ? saved.messages.slice(-20) : []); setDraft(saved.draft ?? ""); }
    } catch { /* Start with a fresh conversation if stored data is invalid. */ }
  }, [storageKey]);
  useEffect(() => {
    try { sessionStorage.setItem(storageKey, JSON.stringify({ open, messages: messages.slice(-20), draft })); } catch { /* Chat remains usable for this visit. */ }
  }, [storageKey, open, messages, draft]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages, pending]);
  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = draft.trim();
    if (!question || pending) return;
    setPending(true); setError("");
    const history = [...messages.map(({ role, content }) => ({ role, content })), { role: "user" as const, content: question }].slice(-8);
    try {
      const response = await fetch("/api/home-chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Workshape could not answer. Try again."); return; }
      setMessages((current) => [...current, { role: "user", content: question },
        { role: "assistant", content: result.answer, links: result.links,
          providerUnavailable: result.providerUnavailable, showWorkQueue: result.showWorkQueue,
          createProcessDescription: canCreate ? result.createProcessDescription : undefined }]);
      setDraft("");
    } catch { setError("Workshape could not answer. Try again."); }
    finally { setPending(false); }
  }

  return <>
    <button className="ai-sidebar-toggle" type="button" aria-label={open ? "Close AI chat" : "Open AI chat"}
      aria-expanded={open} aria-controls="ai-sidebar" onClick={() => setOpen((value) => !value)} title="Ask Workshape">
      <span className="ai-sidebar-sparkle" aria-hidden="true">✦</span>
    </button>
    {open && <aside id="ai-sidebar" className="ai-sidebar" aria-label="Workshape AI chat">
      <div className="ai-sidebar-header"><div><strong>Ask Workshape</strong><small>Chat stays open as you browse</small></div>
        <div className="ai-sidebar-header-actions">
          <button type="button" aria-label="New chat" title="New chat" disabled={pending}
            onClick={() => { setMessages([]); setDraft(""); setError(""); inputRef.current?.focus(); }}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7" />
              <path d="m13 11 7.5-7.5a2.12 2.12 0 0 1 3 3L16 14l-4 1 1-4Z" />
            </svg>
          </button>
          <button type="button" aria-label="Close AI chat" title="Close AI chat" onClick={() => setOpen(false)}>×</button>
        </div></div>
      <div className="ai-sidebar-messages" aria-live="polite" aria-relevant="additions">
        {messages.length === 0 && <div className="ai-sidebar-welcome"><strong>How can I help?</strong>
          <p>Find an app, ask what to do next, or describe an app you want to build.</p>
          {canCreate && <button type="button" title="Start describing a new app" onClick={() => { setDraft("Help me create an app for "); inputRef.current?.focus(); }}>
            Create an app <span aria-hidden="true">→</span></button>}</div>}
        {messages.map((message, index) => <div key={index} className={`ai-sidebar-message ai-sidebar-${message.role}`}>
          <strong>{message.role === "user" ? "You" : "Workshape"}</strong><p>{message.content}</p>
          {message.providerUnavailable && <small className="muted">AI is unavailable. Showing catalog results.</small>}
          {message.links?.map((link) => <Link key={link.id} href={`/processes/${link.id}/request`} title={`Open ${link.name}`}>{link.name} →</Link>)}
          {message.showWorkQueue && <Link href="/work">Open work queue →</Link>}
          {message.createProcessDescription && <Link href="/processes/new?start=ai" title="Open AI app draft" onClick={() => {
            try { sessionStorage.setItem(`workshape-ai-draft:${actorId}`, message.createProcessDescription ?? ""); }
            catch { /* The editor remains available for manual entry. */ }
          }}>Open AI app draft →</Link>}
        </div>)}
        {pending && <p className="ai-sidebar-thinking" role="status">Workshape is thinking…</p>}
        <div ref={endRef} />
      </div>
      <div className="ai-sidebar-bottom">
        {error && <p className="notice error" role="alert">{error}</p>}
        <form onSubmit={send}><label className="sr-only" htmlFor="ai-sidebar-input">Ask Workshape</label>
          <textarea id="ai-sidebar-input" ref={inputRef} rows={3} maxLength={1000} value={draft}
            onChange={(event) => { setDraft(event.target.value); setError(""); }}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            } }} placeholder={`Ask about ${pathname === "/" ? "your work" : "this page"}…`} disabled={pending} required />
          <div><small>Enter to send · Shift+Enter for a new line</small><button type="submit" disabled={pending || !draft.trim()} aria-label="Send question" title="Send question">↑</button></div>
        </form>
      </div>
    </aside>}
  </>;
}
