"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { departmentRenameDraftKey } from "@/lib/department-navigation";
import { appLinkJudgeRubric } from "@/lib/ai-app-link-assessment";
import { chatEventsType, readChatEvents, type ChatReplyPayload } from "@/lib/chat-reply-events";
import { ChatAssessmentScore } from "./chat-assessment-score";
import { ChatPromptCoach } from "./chat-prompt-coach";
import { ChatReplyReview } from "./chat-reply-review";
import { ChatAssessmentExample } from "./chat-assessment-example";
import { getServerChatSnapshot, getWorkshapeChat, type ChatMessage, type ChatTable } from "./workshape-chat-state";

const AssistantContext = createContext<{
  open: boolean;
  toggle: (trigger: HTMLButtonElement) => void;
  openTable: (table: ChatTable, trigger: HTMLButtonElement) => void;
  pending: boolean;
  getTurnMessages: (turnId: string) => Pick<ChatMessage, "role" | "content">[];
  openTurn: (turnId: string, trigger: HTMLButtonElement) => void;
} | null>(null);

export function AskWorkshapeButton({ compact = false }: { compact?: boolean }) {
  const assistant = useContext(AssistantContext);
  if (!assistant) return null;
  return <button type="button" className={compact ? "ai-sidebar-toggle" : "button button-secondary ask-workshape-button"}
    aria-label={compact ? "Ask Workshape" : undefined} aria-expanded={assistant.open} aria-controls="ai-sidebar"
    onClick={(event) => assistant.toggle(event.currentTarget)} title={compact ? "Ask Workshape" : undefined}>
    <span className="ai-sidebar-sparkle" aria-hidden="true">✦</span>
    {!compact && "Ask Workshape"}
  </button>;
}

export function AskAboutTableButton({ model, title, disabled }: ChatTable & { disabled?: boolean }) {
  const assistant = useContext(AssistantContext);
  if (!assistant) return null;
  return <button type="button" className="button button-secondary ask-workshape-button" aria-controls="ai-sidebar" aria-label="Ask about this table"
    disabled={disabled || assistant.pending} onClick={(event) => assistant.openTable({ model, title }, event.currentTarget)}>
    <span className="ai-sidebar-sparkle" aria-hidden="true">✦</span><span>Ask<span className="ask-table-full-label"> about this table</span></span>
  </button>;
}

export function OpenChatTurnButton({ turnId }: { turnId: string | null }) {
  const assistant = useContext(AssistantContext);
  if (!turnId || !assistant?.getTurnMessages(turnId).length) return null;
  return <button className="trace-control" type="button"
    onClick={(event) => assistant.openTurn(turnId, event.currentTarget)}>Open in chat</button>;
}

export function useChatTurnMessages(turnId: string | null) {
  const assistant = useContext(AssistantContext);
  return turnId ? assistant?.getTurnMessages(turnId) ?? [] : [];
}

export function AiWorkspace({ actorId, canCreate, canConfigureAi, aiAvailable, assessmentExampleAvailable, chatScoringAvailable, children }: {
  actorId: string; canCreate: boolean; canConfigureAi: boolean; aiAvailable: boolean; assessmentExampleAvailable: boolean;
  chatScoringAvailable: boolean; children: ReactNode;
}) {
  const chat = getWorkshapeChat(actorId);
  const { messages, draft, sent, pending, error, table, questionTurnId, assessReplies } =
    useSyncExternalStore(chat.subscribe, chat.getSnapshot, getServerChatSnapshot);
  const [open, setOpen] = useState(false);
  const [highlightedTurn, setHighlightedTurn] = useState<{ id: string } | null>(null);
  const [confirmNewChat, setConfirmNewChat] = useState(false);
  const followLatest = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const newChatRef = useRef<HTMLButtonElement>(null);
  const keepChatRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setOpen(chat.getSnapshot().open && window.matchMedia("(min-width: 1100px)").matches);
  }, [chat]);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !open) return;
    const desktop = window.matchMedia("(min-width: 1100px)");
    function syncPanel() {
      if (!panel || (panel.open && panel.matches(":modal") === !desktop.matches)) return;
      if (panel.open) panel.close();
      if (desktop.matches) {
        const focus = document.activeElement;
        panel.show();
        if (toggleRef.current) (inputRef.current ?? closeRef.current)?.focus({ preventScroll: true });
        else if (focus instanceof HTMLElement && focus !== document.body) focus.focus({ preventScroll: true });
      } else {
        panel.showModal();
        closeRef.current?.focus({ preventScroll: true });
      }
    }
    function syncViewport() {
      const viewport = window.visualViewport;
      if (!panel || !viewport) return;
      panel.style.setProperty("--assistant-height", `${viewport.height}px`);
      panel.style.setProperty("--assistant-top", `${viewport.offsetTop}px`);
    }
    syncViewport();
    syncPanel();
    desktop.addEventListener("change", syncPanel);
    window.visualViewport?.addEventListener("resize", syncViewport);
    window.visualViewport?.addEventListener("scroll", syncViewport);
    return () => {
      desktop.removeEventListener("change", syncPanel);
      window.visualViewport?.removeEventListener("resize", syncViewport);
      window.visualViewport?.removeEventListener("scroll", syncViewport);
      panel.close();
    };
  }, [open]);
  useEffect(() => {
    const transcript = messagesRef.current;
    if (open && transcript && followLatest.current) transcript.scrollTop = transcript.scrollHeight;
  }, [open, messages, sent, pending, aiAvailable]);
  useEffect(() => {
    if (!open || !highlightedTurn) return;
    const turn = document.getElementById(`workshape-chat-turn-${highlightedTurn.id}`);
    turn?.focus({ preventScroll: true });
    turn?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedTurn]);
  useEffect(() => {
    if (confirmNewChat) keepChatRef.current?.focus({ preventScroll: true });
  }, [confirmNewChat]);
  useEffect(() => {
    const input = inputRef.current;
    if (!open || !input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [open, aiAvailable, draft, pending]);

  function dismiss(restoreFocus = true) {
    panelRef.current?.close();
    setOpen(false);
    setHighlightedTurn(null);
    setConfirmNewChat(false);
    chat.update({ open: false });
    if (restoreFocus) {
      const trigger = toggleRef.current ?? document.querySelector<HTMLButtonElement>(".ai-sidebar-toggle");
      trigger?.focus({ preventScroll: true });
    }
    toggleRef.current = null;
  }

  function keepChat() {
    setConfirmNewChat(false);
    newChatRef.current?.focus({ preventScroll: true });
  }

  function startNewChat() {
    setConfirmNewChat(false);
    setHighlightedTurn(null);
    followLatest.current = true;
    chat.update({ messages: [], sent: null, draft: "", table: null, error: null, completedTurns: 0, questionTurnId: null });
    (inputRef.current ?? newChatRef.current)?.focus({ preventScroll: true });
  }

  function requestNewChat() {
    const current = chat.getSnapshot();
    if (current.messages.length || current.draft.trim() || current.sent) setConfirmNewChat(true);
    else startNewChat();
  }

  function dismissWithEscape() {
    if (confirmNewChat) keepChat();
    else dismiss();
  }

  function toggle(trigger: HTMLButtonElement) {
    if (open) { dismiss(); return; }
    toggleRef.current = trigger;
    followLatest.current = true;
    setOpen(true);
    chat.update({ open: true });
  }

  function openTable(selection: ChatTable, trigger: HTMLButtonElement) {
    if (chat.getSnapshot().pending) return;
    toggleRef.current = trigger;
    followLatest.current = true;
    setHighlightedTurn(null);
    setOpen(true);
    chat.update({ open: true, table: selection, error: null, sent: null, questionTurnId: null });
    if (open) inputRef.current?.focus({ preventScroll: true });
  }

  function openTurn(turnId: string, trigger: HTMLButtonElement) {
    toggleRef.current = trigger;
    followLatest.current = false;
    setHighlightedTurn({ id: turnId });
    setOpen(true);
    chat.update({ open: true });
  }

  function suggest(question: string) {
    chat.update({ draft: question });
    inputRef.current?.focus();
  }

  async function sendMessage(input: { kind: "draft" } | { kind: "choice"; turnId: string; text: string } | { kind: "retry" } = { kind: "draft" }) {
    const current = chat.getSnapshot();
    if (input.kind === "retry" && !current.error?.retryable) return;
    const question = input.kind === "choice" ? input.text : input.kind === "retry" ? current.sent?.content : current.draft.trim();
    if (!aiAvailable || !question || current.pending) return;
    const choiceFor = input.kind === "choice" ? input.turnId : input.kind === "retry" ? current.sent?.choiceFor : undefined;
    if (choiceFor && (current.table || current.questionTurnId !== choiceFor ||
      !current.messages.at(-1)?.clarification?.choices.includes(question))) return;
    const previous = current.sent;
    followLatest.current = true;
    setHighlightedTurn(null);
    setConfirmNewChat(false);
    inputRef.current?.focus({ preventScroll: true });
    const turn = { number: current.completedTurns + 1,
      id: previous?.content === question && previous.choiceFor === choiceFor ? previous.turnId : globalThis.crypto?.randomUUID?.() };
    const userMessage: ChatMessage = { role: "user", content: question, turnId: turn.id, table: current.table ?? undefined };
    chat.update({ sent: { ...userMessage, choiceFor }, pending: true, error: null });
    // Table permissions can change between turns. Send fresh metadata with the current question.
    const previousMessages = current.table ? [] : current.messages.filter((message) => !message.table);
    const history = [...previousMessages, userMessage]
      .slice(-8).map(({ role, content, clarification }) => ({ role, content,
        ...(role === "assistant" && clarification?.reason === "department" ? { mapDepartmentChoices: clarification.choices } : {}) }));
    let displayed: ChatMessage | undefined;
    function showReply(result: ChatReplyPayload, scoring: boolean) {
      if (displayed || (result.source !== "ai" && result.source !== "workspace") || typeof result.answer !== "string") return;
      const reply: ChatMessage = {
        role: "assistant", content: result.answer, turnId: turn.id, table: current.table ?? undefined, links: result.links,
        workspaceHandoff: result.source === "workspace" && !result.namedAppLinkCorrected ? true : undefined,
        namedAppLinkCorrected: result.namedAppLinkCorrected,
        promptPilot: result.promptPilot,
        showWorkQueue: result.showWorkQueue, clarification: result.clarification ?? undefined,
        replyTraceId: result.traceId ?? undefined, checks: result.checks, assessment: scoring ? "pending" : undefined,
        createProcessDescription: canCreate ? result.createProcessDescription ?? undefined : undefined,
        createMap: result.createMap ?? undefined, openLandscape: result.openLandscape,
        openAgentBuilderDomainId: result.openAgentBuilderDomainId ?? undefined,
        openTemplateSetupDomainId: result.openTemplateSetupDomainId ?? undefined,
        departmentRename: result.departmentRename ?? undefined,
      };
      displayed = reply;
      chat.update({ messages: [...chat.getSnapshot().messages, userMessage, reply], pending: false, sent: null,
        draft: choiceFor || current.draft.trim() !== question ? current.draft : "", completedTurns: turn.number,
        questionTurnId: reply.clarification ? turn.id ?? null : null });
    }

    function showAssessment(assessment: ChatMessage["assessment"]) {
      const latest = chat.getSnapshot();
      if (!displayed || !latest.messages.includes(displayed)) return;
      const revised = { ...displayed, assessment: latest.assessReplies ? assessment : undefined };
      chat.update({ messages: latest.messages.map((message) => message === displayed ? revised : message) });
      displayed = revised;
    }

    try {
      const response = await fetch("/api/home-chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, chatTurn: turn, tableModel: current.table?.model,
          assessReply: chatScoringAvailable && current.assessReplies && !current.table }) });
      if (response.ok && response.headers.get("content-type")?.startsWith(chatEventsType)) {
        await readChatEvents(response, (event) => {
          if (event.type === "reply") showReply(event.reply, true);
          if (event.type === "assessment") showAssessment(event.assessment);
        });
        if (!displayed) throw new Error("Chat reply missing from stream");
      } else {
        const result = await response.json();
        if (response.ok) showReply(result, false);
        if (!displayed) {
          chat.update({ pending: false, error: { message: typeof result.error === "string" ? result.error :
            "Workshape could not get an AI response. Try again.", provider: response.status >= 500,
            retryable: response.ok || response.status >= 500 || response.status === 429 || response.status === 408 } });
        }
      }
    } catch {
      if (!displayed) chat.update({ pending: false, error: { message: "Workshape could not get an AI response. Try again.",
        provider: false, retryable: true } });
    } finally {
      if (displayed?.assessment === "pending") showAssessment({ status: "unavailable", score: null, reason: null });
    }
  }

  const conversation = sent ? [...messages, sent] : messages;
  const draftInFlight = pending && !sent?.choiceFor && sent?.content === draft.trim();

  return <AssistantContext.Provider value={{ open, toggle, openTurn, openTable, pending, getTurnMessages: (turnId) => conversation
    .filter((message) => message.turnId === turnId).map(({ role, content }) => ({ role, content })) }}>
    {children}
    <dialog ref={panelRef} id="ai-sidebar" className="ai-sidebar" aria-labelledby="ai-sidebar-title"
      onCancel={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); dismissWithEscape(); } }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.target instanceof Element && event.target.closest("dialog") === event.currentTarget) {
          event.preventDefault();
          dismissWithEscape();
        }
      }}
      onClick={(event) => {
        if (panelRef.current?.matches(":modal") && event.target instanceof Element && event.target.closest("a[href]") &&
            !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) dismiss(false);
      }}>
      <div className="ai-sidebar-header"><div><h2 id="ai-sidebar-title">Ask Workshape</h2></div>
        <div className="ai-sidebar-header-actions">
          <button ref={newChatRef} type="button" aria-label="New chat" title="New chat" disabled={pending}
            onClick={requestNewChat}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7" />
              <path d="m13 11 7.5-7.5a2.12 2.12 0 0 1 3 3L16 14l-4 1 1-4Z" />
            </svg>
          </button>
          <button ref={closeRef} type="button" aria-label="Close AI chat" title="Close AI chat" onClick={() => dismiss()}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5 19 19M19 5 5 19" />
            </svg></button>
        </div></div>
      {confirmNewChat && <div className="ai-sidebar-confirm" role="group" aria-labelledby="ai-new-chat-title">
        <strong id="ai-new-chat-title">Start a new chat?</strong>
        <p>This clears the conversation and any unsent message in this tab.</p>
        <div>
          <button ref={keepChatRef} type="button" className="trace-control" onClick={keepChat}>Keep chat</button>
          <button type="button" className="trace-control is-primary" onClick={startNewChat}>Start new chat</button>
        </div>
      </div>}
      <div ref={messagesRef} className={`ai-sidebar-messages${messages.length === 0 && !sent ? " is-empty" : ""}`}
        onScroll={({ currentTarget }) => {
          followLatest.current = currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop < 72;
        }}>
        {aiAvailable && messages.length === 0 && !sent && <div className="ai-sidebar-welcome">
          <span className="ai-sidebar-welcome-mark" aria-hidden="true">✦</span>
          <strong>{table ? table.title : "How can I help?"}</strong>
          <p>{table ? "Ask what the table is for or what a column means." : "Ask a question, find an app, or map a process."}</p>
          <div className="ai-sidebar-starters" aria-label="Suggested questions">
            {table ? <button type="button" onClick={() => suggest("What is this table for?")}>Explain this table <span aria-hidden="true">↗</span></button> : <>
            <button type="button" onClick={() => suggest("Find an app for ")}>Find an app <span aria-hidden="true">↗</span></button>
            <Link href="/work">Open work queue <span aria-hidden="true">→</span></Link>
            <button type="button" onClick={() => suggest("Map a process in ")}>Map a process <span aria-hidden="true">↗</span></button>
            {canCreate && <button type="button" onClick={() => suggest("Help me create an app for ")}>Create an app <span aria-hidden="true">↗</span></button>}</>}
          </div>
          {!table && assessmentExampleAvailable && <ChatAssessmentExample />}
        </div>}
        <div role="log" aria-label="Conversation" aria-relevant="additions">
          <ol className="ai-sidebar-transcript" role="list">
            {conversation.map((message, index) =>
              <li key={message.turnId ? `${message.turnId}-${message.role}` : index} className={`ai-sidebar-message ai-sidebar-${message.role}`}
                id={message.role === "user" && message.turnId ? `workshape-chat-turn-${message.turnId}` : undefined}
                tabIndex={message.role === "user" && message.turnId ? -1 : undefined}
                data-highlighted={Boolean(highlightedTurn && message.turnId === highlightedTurn.id)}>
                {message.role === "assistant" && <span className="ai-sidebar-avatar" aria-hidden="true">✦</span>}
                <div className="ai-sidebar-turn"><strong>{message.role === "user" ? "You" : "Workshape"}{message.role === "user" && message.table && <small> · {message.table.title}</small>}
                  {message === sent && error && <small> · Reply failed</small>}
                  {message.workspaceHandoff && <small> · Workspace handoff</small>}
                  {message.promptPilot && <small> · Prompt pilot</small>}</strong>
                  <div className="ai-sidebar-bubble"><p>{message.content}</p>
                    {message.clarification && message.turnId && questionTurnId === message.turnId && message.clarification.choices.length > 0 &&
                      <div className="ai-chat-choices" role="group" aria-label="Suggested answers">
                        {message.clarification.choices.map((choice) =>
                          <button key={choice} className="trace-control" type="button" disabled={pending}
                            onClick={() => void sendMessage({ kind: "choice", turnId: message.turnId!, text: choice })}>{choice}</button>)}
                      </div>}
                    {message.links?.map((link) => <Link key={link.id} href={`/processes/${link.id}/request`} title={`Open ${link.name}`}>{link.name} →</Link>)}
                    {message.showWorkQueue && <Link href="/work">Open work queue →</Link>}
                    {message.openLandscape && <Link href="/process-landscape">Open process landscape →</Link>}
                    {message.openAgentBuilderDomainId && <Link href={`/modules/${message.openAgentBuilderDomainId}?view=agents&build=open`}>
                      Open agent setup →</Link>}
                    {message.openTemplateSetupDomainId && <Link href={`/modules/${message.openTemplateSetupDomainId}?view=library&templates=open`}>
                      Open resource setup →</Link>}
                    {message.departmentRename && <Link href={`/modules/${message.departmentRename.domainId}?settings=rename`} onClick={() => {
                      const draft = message.departmentRename;
                      if (!draft) return;
                      try { sessionStorage.setItem(departmentRenameDraftKey(actorId, draft.domainId), JSON.stringify(draft)); }
                      catch { /* Settings remains available for manual entry. */ }
                    }}>Review department rename →</Link>}
                    {message.createMap && <Link href={`/modules/${message.createMap.domainId}/maps/new`} onClick={() => {
                      try { sessionStorage.setItem(`workshape-ai-map-draft:${actorId}`, JSON.stringify(message.createMap)); }
                      catch { /* The whiteboard remains available for manual editing. */ }
                    }}>Open AI process draft →</Link>}
                    {message.createProcessDescription && <Link href="/processes/new?start=ai" title="Open AI app draft" onClick={() => {
                      try { sessionStorage.setItem(`workshape-ai-draft:${actorId}`, message.createProcessDescription ?? ""); }
                      catch { /* The editor remains available for manual entry. */ }
                    }}>Open AI app draft →</Link>}
                  </div>
                  {message.role === "assistant" && (message.replyTraceId || message.checks || message.assessment) && <div className="ai-chat-reply-tools">
                    {message.replyTraceId && <ChatReplyReview key={message.replyTraceId} id={message.replyTraceId} active={open} />}
                    {chatScoringAvailable && message.assessment && (message.assessment !== "pending" && message.assessment.score !== null
                      ? <ChatAssessmentScore title="AI app link fit" label="AI link fit" score={message.assessment.score}
                        reason={message.assessment.reason ?? appLinkJudgeRubric.criteria[message.assessment.score - 1]} />
                      : <span className="ai-chat-score-status" role="status">{message.assessment === "pending" ? "Checking app link fit…" :
                        message.assessment.status === "unavailable" ? "AI score unavailable" : "AI score inconclusive"}</span>)}
                    {message.checks && (message.checks.appLinks !== "skipped" || message.checks.workspaceActions !== "skipped" ||
                      message.checks.reply === "failed") && <details>
                        <summary>Reply checks</summary>
                        <ul>
                          {message.checks.reply === "failed" && <li>Some reply options could not be verified.</li>}
                          {message.checks.appLinks !== "skipped" && <li>{message.checks.appLinks === "passed" ?
                            "Published app links verified." : message.namedAppLinkCorrected ?
                              "Workshape replaced an app link that didn’t match your request." : "An unavailable app link was removed."}</li>}
                          {message.checks.workspaceActions !== "skipped" && <li>{message.checks.workspaceActions === "passed" ?
                            "Suggested workspace actions verified." : "An unavailable workspace action was removed."}</li>}
                        </ul>
                      </details>}
                  </div>}
                </div>
              </li>)}
          </ol>
        </div>
        {!aiAvailable && <div className="ai-sidebar-welcome">
          <strong>AI provider setup required</strong>
          <p>{canConfigureAi ? "Add an OpenAI API key in Administration to enable chat." : "Ask your HR function owner to connect an AI provider."}</p>
          <div className="ai-sidebar-starters" aria-label="Available actions">
            {canConfigureAi && <Link href="/admin#admin-ai-title">Configure AI provider <span aria-hidden="true">→</span></Link>}
            <Link href="/processes">Browse apps <span aria-hidden="true">→</span></Link>
          </div>
        </div>}
        {pending && <p className="ai-sidebar-thinking" role="status">Workshape is replying…</p>}
      </div>
      {aiAvailable && <div className="ai-sidebar-bottom">
        {chatScoringAvailable && !table && <label className="ai-chat-score-control">
          <input type="checkbox" checked={assessReplies} onChange={(event) => chat.update({ assessReplies: event.target.checked })} />
          <span>Score app links with Jev <small>Named app lookups only. Jev sees generic link labels.</small></span>
        </label>}
        {error && <div className="notice error ai-chat-error"><p role="alert">{error.message}</p>
          <div className="ai-chat-error-actions">
            {sent && error.retryable && <button type="button" className="trace-control" onClick={() => void sendMessage({ kind: "retry" })}>
              {sent.choiceFor ? "Retry answer" : "Retry message"}
            </button>}
            {canConfigureAi && error.provider && <Link className="text-link" href="/admin#admin-ai-title">Open AI provider settings</Link>}
          </div>
        </div>}
        {table && <div className="ai-table-context">
          <div><strong>{table.title}</strong><small>Table and column descriptions</small></div>
          <button type="button" className="button button-text" disabled={pending}
            onClick={() => { chat.update({ table: null, sent: null, error: null }); inputRef.current?.focus(); }}>Clear context</button>
        </div>}
        <form onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <label className="sr-only" htmlFor="ai-sidebar-input">Message Workshape</label>
          <textarea id="ai-sidebar-input" ref={inputRef} rows={2} maxLength={1000} value={draftInFlight ? "" : draft}
            aria-describedby="ai-sidebar-hint"
            onChange={(event) => chat.update({ draft: event.target.value })}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            } }} placeholder={table ? "Ask about this table…" : "Message Workshape…"} readOnly={pending} required />
          <small className="sr-only" id="ai-sidebar-hint">Enter to send. Shift and Enter for a new line.</small>
          <button type="submit" disabled={pending || !draft.trim()} aria-label="Send message" title="Send message">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
          </button>
        </form>
        {canCreate && !table && !pending && draft.trim() && <ChatPromptCoach key={draft} draft={draft} apply={suggest} />}
      </div>}
    </dialog>
  </AssistantContext.Provider>;
}
