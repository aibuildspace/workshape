"use client";

import Link from "next/link";
import { FileText, MessageSquare, Plus, Workflow, Wrench } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { FirstPaint } from "./first-paint";
import { MapDraftLink } from "./map-draft-link";
import { Greeting } from "./greeting";
import { ChatActions } from "./chat-actions";
import { ChatHistory } from "./chat-history";
import { ChatFind } from "./chat-find";
import { chatMessageMatches, chatSearchParts } from "@/lib/chat-search";
import { ChatMessageControls } from "./chat-message-controls";
import { chatFileError, chatFileExtensions } from "@/lib/chat-file-limits";
import { chatResponseError, interruptedChatError } from "@/lib/chat-error";
import { appLinkJudgeRubric } from "@/lib/ai-app-link-assessment";
import { chatEventsType, readChatEvents, type ChatReplyPayload } from "@/lib/chat-reply-events";
import { ChatAssessmentScore } from "./chat-assessment-score";
import { ChatPromptCoach } from "./chat-prompt-coach";
import { ChatReplyReview } from "./chat-reply-review";
import { finishChatDraft, getServerChatSnapshot, getWorkshapeChat, noChatFiles, type ChatMessage, type ChatTable } from "./workshape-chat-state";

const AssistantContext = createContext<{
  open: boolean;
  toggle: (trigger: HTMLButtonElement) => void;
  openTable: (table: ChatTable, trigger: HTMLButtonElement) => void;
  pending: boolean;
  getTurnMessages: (turnId: string) => Pick<ChatMessage, "role" | "content">[];
  openTurn: (turnId: string, trigger: HTMLButtonElement) => void;
  homePanel: ReactNode;
  openChat: (trigger: HTMLButtonElement, id?: string) => void;
} | null>(null);

function AssistantMark() {
  return <svg className="ai-assistant-mark" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
    <path d="m3.5 8 2.7 9 3.3-6 3.3 6 2.6-9" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M18.5 4.1c.3 1.5.9 2.1 2.4 2.4-1.5.3-2.1.9-2.4 2.4-.3-1.5-.9-2.1-2.4-2.4 1.5-.3 2.1-.9 2.4-2.4Z" fill="currentColor" />
  </svg>;
}

export function AiHome() {
  return useContext(AssistantContext)?.homePanel ?? null;
}

export function MapChatLinks({ actorId, onOpen }: { actorId: string; onOpen: () => void }) {
  const assistant = useContext(AssistantContext);
  const chat = getWorkshapeChat(actorId);
  const { conversations, pending } = useSyncExternalStore(chat.subscribe, chat.getSnapshot, getServerChatSnapshot);
  function resume(trigger: HTMLButtonElement, id?: string) {
    onOpen();
    assistant?.openChat(trigger, id);
  }
  return <details className="map-group" open>
    <summary>Recent chats</summary>
    <button type="button" disabled={pending} onClick={(event) => resume(event.currentTarget)}>
      <Plus /> New chat</button>
    {conversations.slice(0, 6).map((item) => <button key={item.id} type="button" disabled={pending}
      title={item.title} onClick={(event) => resume(event.currentTarget, item.id)}>
      <MessageSquare /><span>{item.title}</span></button>)}
  </details>;
}

export function AskWorkshapeButton({ compact = false }: { compact?: boolean }) {
  const assistant = useContext(AssistantContext);
  if (!assistant) return null;
  return <button type="button" className={compact ? "ai-sidebar-toggle" : "button button-secondary ask-workshape-button"}
    aria-label={compact ? "Ask Workshape" : undefined} aria-expanded={assistant.open} aria-controls="ai-sidebar"
    onClick={(event) => assistant.toggle(event.currentTarget)}>
    <span className="ai-sidebar-sparkle" aria-hidden="true"><AssistantMark /></span>
    {compact ? <span className="ai-toggle-tooltip" aria-hidden="true">Ask Workshape</span> : <span>Ask Workshape</span>}
  </button>;
}

export function AskAboutTableButton({ model, title, disabled }: ChatTable & { disabled?: boolean }) {
  const assistant = useContext(AssistantContext);
  if (!assistant) return null;
  return <button type="button" className="button button-secondary ask-workshape-button" aria-controls="ai-sidebar" aria-label="Ask about this table"
    disabled={disabled || assistant.pending} onClick={(event) => assistant.openTable({ model, title }, event.currentTarget)}>
    <span className="ai-sidebar-sparkle" aria-hidden="true"><AssistantMark /></span><span>Ask<span className="ask-table-full-label"> about this table</span></span>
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

export function AiWorkspace({ actorId, canCreate, canConfigureAi, aiAvailable, chatScoringAvailable, home = false, firstName, homeWork, children }: {
  actorId: string; canCreate: boolean; canConfigureAi: boolean; aiAvailable: boolean;
  chatScoringAvailable: boolean; home?: boolean; firstName: string; homeWork: ReactNode; children: ReactNode;
}) {
  const chat = getWorkshapeChat(actorId);
  const snapshot = useSyncExternalStore(chat.subscribe, chat.getSnapshot, getServerChatSnapshot);
  const { messages, draft, draftInFlight, sent, files, pending, error, table, questionTurnId, assessReplies, conversations, conversationId, title, storageError } = snapshot;
  const [showLatest, setShowLatest] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [findState, setFindState] = useState<{ conversationId: string; query: string; selected: number } | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [open, setOpen] = useState(home);
  const [highlightedTurn, setHighlightedTurn] = useState<{ id: string } | null>(null);
  const [fileError, setFileError] = useState("");
  const [draggingFiles, setDraggingFiles] = useState(false);
  const dragDepth = useRef(0);
  const followLatest = useRef(true);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const historyButtonRef = useRef<HTMLButtonElement>(null);
  const findButtonRef = useRef<HTMLButtonElement>(null);
  const editConfirmationRef = useRef<HTMLDivElement>(null);
  const conversation = sent ? [...messages, sent] : messages;
  const findOpen = !historyOpen && findState?.conversationId === conversationId;
  const findQuery = findOpen ? findState.query : "";
  const findMatches = chatMessageMatches(conversation, findQuery);
  const empty = aiAvailable && !conversation.length && !table && !historyOpen && !findOpen;
  const selectedMatch = Math.min(findState?.selected ?? 0, Math.max(0, findMatches.length - 1));
  const matchingMessage = findOpen ? findMatches[selectedMatch] : undefined;
  useLayoutEffect(() => {
    setOpen(home || (chat.getSnapshot().open && window.matchMedia("(min-width: 1100px)").matches));
  }, [chat, home]);
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel?.dataset.restoring || snapshot === getServerChatSnapshot()) return;
    delete panel.dataset.restoring;
    panel.dataset.empty = String(empty);
    if (!open) panel.close();
  }, [empty, open, snapshot]);
  useLayoutEffect(() => {
    if (home) return;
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
        (inputRef.current ?? closeRef.current)?.focus({ preventScroll: true });
      }
    }
    syncPanel();
    desktop.addEventListener("change", syncPanel);
    return () => {
      desktop.removeEventListener("change", syncPanel);
      panel.close();
    };
  }, [open, home]);
  useEffect(() => {
    if (!open) return;
    function syncViewport() {
      const panel = panelRef.current;
      const viewport = window.visualViewport;
      if (!panel || !viewport) return;
      panel.style.setProperty("--assistant-height", `${viewport.height}px`);
      panel.style.setProperty("--assistant-top", `${viewport.offsetTop}px`);
      // Only override the CSS height for a smaller visual viewport, such as an on-screen keyboard.
      if (home && viewport.height < window.innerHeight) {
        const top = Math.max(0, panel.getBoundingClientRect().top - viewport.offsetTop);
        panel.style.setProperty("--chat-home-height", `${Math.max(180, viewport.height - top - 8)}px`);
      } else panel.style.removeProperty("--chat-home-height");
    }
    syncViewport();
    window.visualViewport?.addEventListener("resize", syncViewport);
    window.visualViewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    return () => {
      window.visualViewport?.removeEventListener("resize", syncViewport);
      window.visualViewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
    };
  }, [open, home]);
  useLayoutEffect(() => {
    const transcript = messagesRef.current;
    if (!open || !transcript || historyOpen || findOpen && findQuery.trim()) return;
    if (followLatest.current) {
      transcript.scrollTop = transcript.scrollHeight;
      setShowLatest(false);
    } else setShowLatest(transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop >= 72);
  }, [open, messages, sent, pending, error, aiAvailable, historyOpen, findOpen, findQuery]);
  useEffect(() => {
    if (!open || historyOpen || !findState || findState.conversationId !== conversationId) return;
    const transcript = messagesRef.current;
    const index = chatMessageMatches(sent ? [...messages, sent] : messages, findState.query)[selectedMatch];
    if (!transcript || index === undefined) return;
    const match = transcript.querySelector<HTMLElement>(`[data-chat-message-index="${index}"]`);
    if (!match) return;
    followLatest.current = false;
    transcript.scrollTop += match.getBoundingClientRect().top - transcript.getBoundingClientRect().top - 12;
    setShowLatest(transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop >= 72);
  }, [open, historyOpen, findState, conversationId, selectedMatch, messages, sent]);
  useEffect(() => {
    if (!open || !highlightedTurn) return;
    const turn = document.getElementById(`workshape-chat-turn-${highlightedTurn.id}`);
    turn?.focus({ preventScroll: true });
    turn?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedTurn]);
  useEffect(() => { if (editingIndex !== null) editConfirmationRef.current?.focus({ preventScroll: true }); }, [editingIndex]);
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!open || !input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [open, aiAvailable, draft, pending, historyOpen, findOpen]);

  function dismiss(restoreFocus = true) {
    panelRef.current?.close();
    setOpen(false);
    setHighlightedTurn(null);
    dragDepth.current = 0;
    setDraggingFiles(false);
    chat.update({ open: false });
    if (restoreFocus) {
      const trigger = toggleRef.current ?? document.querySelector<HTMLButtonElement>(".ai-sidebar-toggle");
      requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
    }
    toggleRef.current = null;
  }

  function finishConversationTransition(query?: string) {
    setHighlightedTurn(null);
    followLatest.current = !query;
    setShowLatest(false);
    setFileError("");
    dragDepth.current = 0;
    setDraggingFiles(false);
    setFindState(query ? { conversationId: chat.getSnapshot().conversationId, query, selected: 0 } : null);
    setEditingIndex(null);
    setHistoryOpen(false);
    if (!query) requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }

  function startNewChat() {
    if (!chat.newConversation()) return;
    finishConversationTransition();
  }
  function openSavedConversation(id: string, query?: string) {
    if (chat.openConversation(id)) {
      finishConversationTransition(query);
    }
  }

  function closeFind() {
    setFindState(null);
    const transcript = messagesRef.current;
    followLatest.current = !transcript || transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 72;
    findButtonRef.current?.focus({ preventScroll: true });
  }

  function dismissWithEscape() {
    if (editingIndex !== null) { setEditingIndex(null); inputRef.current?.focus(); }
    else if (historyOpen) { setHistoryOpen(false); historyButtonRef.current?.focus(); }
    else if (findOpen) closeFind();
    else if (!home) dismiss();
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
    setHistoryOpen(false);
    setFindState(null);
    toggleRef.current = trigger;
    followLatest.current = true;
    setHighlightedTurn(null);
    setFileError("");
    setOpen(true);
    chat.update({ open: true, table: selection, error: null, sent: null, questionTurnId: null });
    if (open) inputRef.current?.focus({ preventScroll: true });
  }

  function openTurn(turnId: string, trigger: HTMLButtonElement) {
    setHistoryOpen(false);
    setFindState(null);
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

  function attachFiles(incoming: FileList) {
    if (!incoming.length) return;
    const current = chat.getSnapshot();
    if (!aiAvailable || current.pending) return;
    setHistoryOpen(false);
    if (current.table) {
      setFileError("Clear the table context to attach files.");
      return;
    }
    const next = [...current.files, ...Array.from(incoming)];
    const problem = chatFileError(next);
    setFileError(problem ?? "");
    if (!problem) {
      chat.update({ files: next });
      inputRef.current?.focus({ preventScroll: true });
    }
  }

  async function sendMessage(input: { kind: "draft" } | { kind: "choice"; turnId: string; text: string } | { kind: "retry" } = { kind: "draft" }) {
    setHistoryOpen(false);
    const current = chat.getSnapshot();
    if (input.kind === "retry" && !current.error?.retryable) return;
    if (input.kind === "retry" && current.error?.needsFiles && !current.files.length) return;
    const attachments = input.kind === "retry" ? current.error?.needsFiles ? current.files : current.sent?.files ?? noChatFiles :
      input.kind === "draft" && !current.table ? current.files : noChatFiles;
    const question = input.kind === "choice" ? input.text : input.kind === "retry" ? current.sent?.content :
      current.draft.trim() || (attachments.length ? "Summarise the attached files." : "");
    if (!aiAvailable || !question || current.pending) return;
    const choiceFor = input.kind === "choice" ? input.turnId : input.kind === "retry" ? current.sent?.choiceFor : undefined;
    if (choiceFor && (current.table || current.questionTurnId !== choiceFor ||
      !current.messages.at(-1)?.clarification?.choices.includes(question))) return;
    const previous = current.sent;
    setFindState(null);
    followLatest.current = true;
    setHighlightedTurn(null);
    setFileError("");
    inputRef.current?.focus({ preventScroll: true });
    const turn = { number: current.completedTurns + 1,
      id: previous?.content === question && previous.choiceFor === choiceFor && previous.files === attachments ?
        previous.turnId : globalThis.crypto?.randomUUID?.() };
    const userMessage: ChatMessage = { role: "user", content: question, turnId: turn.id, table: current.table ?? undefined,
      attachments: attachments.length ? attachments.map(({ name }) => name) : undefined };
    chat.update({ sent: { ...userMessage, choiceFor, files: attachments }, pending: true, error: null,
      context: current.context.task || current.table ? current.context : { ...current.context, task: question },
      draftInFlight: !choiceFor && current.draft.trim() === question });
    // Table permissions can change between turns. Send fresh metadata with the current question.
    const previousMessages = current.table ? [] : current.messages.filter((message) => !message.table);
    const history = [...previousMessages, userMessage]
      .slice(-8).map(({ role, content, clarification }) => ({ role, content,
        ...(role === "assistant" && clarification?.reason === "department" ? { mapDepartmentChoices: clarification.choices } : {}) }));
    let displayed: ChatMessage | undefined;
    function showReply(result: ChatReplyPayload, scoring: boolean) {
      if (displayed || (result.source !== "ai" && result.source !== "workspace") || typeof result.answer !== "string") return;
      const reply: ChatMessage = {
        conversationContext: result.conversationContext ?? undefined,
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
      const latest = chat.getSnapshot();
      chat.update({ messages: [...latest.messages, userMessage, reply], pending: false, sent: null,
        context: result.conversationContext ?? latest.context,
        ...finishChatDraft(latest, true), completedTurns: turn.number,
        files: !choiceFor && current.files === attachments ? noChatFiles : current.files,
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
      const json = JSON.stringify({ messages: history, context: current.table ? undefined : current.context, chatTurn: turn, tableModel: current.table?.model,
        assessReply: chatScoringAvailable && current.assessReplies && !current.table && !attachments.length });
      const form = attachments.length ? new FormData() : null;
      if (form) {
        form.set("message", json);
        attachments.forEach((file) => form.append("file", file));
      }
      const response = await fetch("/api/home-chat", { method: "POST",
        headers: form ? { "x-workshape-chat-actor": actorId } : { "Content-Type": "application/json" }, body: form ?? json });
      if (response.ok && response.headers.get("content-type")?.startsWith(chatEventsType)) {
        await readChatEvents(response, (event) => {
          if (event.type === "reply") showReply(event.reply, true);
          if (event.type === "assessment") showAssessment(event.assessment);
        });
        if (!displayed) throw new Error("Chat reply missing from stream");
      } else {
        const result = await response.json().catch(() => null);
        if (response.ok && result) showReply(result, false);
        if (!displayed) {
          chat.update({ pending: false, ...finishChatDraft(chat.getSnapshot(), false), error: chatResponseError(response.status, result?.error) });
        }
      }
    } catch {
      if (!displayed) chat.update({ pending: false, ...finishChatDraft(chat.getSnapshot(), false), error: interruptedChatError() });
    } finally {
      if (displayed?.assessment === "pending") showAssessment({ status: "unavailable", score: null, reason: null });
    }
  }

  const queuedFiles = table || (pending && sent?.files === files) ? noChatFiles : files;

  const panel = <dialog ref={panelRef} id="ai-sidebar" className={`ai-sidebar${home ? " ai-home" : ""}`} open={home || undefined} aria-labelledby="ai-sidebar-title"
      data-empty={empty} suppressHydrationWarning
      onCancel={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); dismissWithEscape(); } }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.target instanceof Element && event.target.closest("dialog") === event.currentTarget) {
          event.preventDefault();
          dismissWithEscape();
        }
      }}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current++;
        if (aiAvailable && !table && !pending) setDraggingFiles(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = aiAvailable && !pending ? "copy" : "none";
      }}
      onDragLeave={() => {
        if (dragDepth.current > 0) dragDepth.current--;
        if (!dragDepth.current) setDraggingFiles(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepth.current = 0;
        setDraggingFiles(false);
        attachFiles(event.dataTransfer.files);
      }}
      onClick={(event) => {
        if (panelRef.current?.matches(":modal") && event.target instanceof Element && event.target.closest("a[href]") &&
            !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) dismiss(false);
      }}>
      <FirstPaint layout="chat" storageKey={`workshape-ai-sidebar:${actorId}`} />
      <div className="ai-sidebar-header"><div className="ai-chat-identity">
        <span className="ai-chat-identity-mark" aria-hidden="true"><AssistantMark /></span>
        <div><h2 id="ai-sidebar-title">Ask Workshape</h2><small title={title}>{aiAvailable ? title === "New conversation" ? "New chat" : title : "AI setup required"}</small></div>
      </div>
        <div className="ai-sidebar-header-actions">
          {(!home || !!conversation.length || !!draft || !!files.length || historyOpen || table) && <button type="button" className="ai-chat-new" aria-label="New chat" title={pending ? "Wait for the reply to finish before starting a new chat" : "New chat"} disabled={pending}
            onClick={startNewChat}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7" />
              <path d="m13 11 7.5-7.5a2.12 2.12 0 0 1 3 3L16 14l-4 1 1-4Z" />
            </svg>
            <span aria-hidden="true">New chat</span>
          </button>}
          {conversation.length > 0 && <button ref={findButtonRef} type="button" aria-label="Find in conversation" title="Find in conversation" aria-expanded={findOpen} aria-controls="chat-find-panel"
            onClick={() => {
              if (findOpen) closeFind();
              else { setHistoryOpen(false); setFindState({ conversationId, query: "", selected: 0 }); }
            }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
          </button>}
          <button ref={historyButtonRef} type="button" className="chat-history-toggle" title="Conversation history" aria-label="Conversation history" aria-expanded={historyOpen} disabled={pending}
            onClick={() => { setFindState(null); chat.refreshHistory(); setHistoryOpen(!historyOpen); }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7M3 3v6h6M12 7v5l3 2" /></svg><span>History</span>
          </button>
          {!home && <button ref={closeRef} type="button" aria-label="Close AI chat" title="Close AI chat" onClick={() => dismiss()}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5 19 19M19 5 5 19" />
            </svg></button>}
        </div></div>
      {storageError && <p className="chat-storage-error" role="status">{storageError}</p>}
      {historyOpen && <ChatHistory conversations={conversations} currentId={conversationId} title={title}
        onRename={(name) => chat.renameConversation(name)} onOpen={openSavedConversation} />}
      {findOpen && <ChatFind query={findQuery} selected={selectedMatch} total={findMatches.length}
        onChange={(query) => setFindState({ conversationId, query, selected: 0 })} onStep={(step) => {
          if (findMatches.length) setFindState({ conversationId, query: findQuery, selected: (selectedMatch + step + findMatches.length) % findMatches.length });
        }} onClose={closeFind} />}
      {editingIndex !== null && <div ref={editConfirmationRef} tabIndex={-1} className="ai-sidebar-confirm" role="group" aria-label="Edit message">
        <strong>Edit and resend in a new conversation?</strong>
        <p>The original conversation and later replies stay in history. Review the edited message before sending. Attach files again if needed.</p>
        <button className="trace-control" type="button" onClick={() => setEditingIndex(null)}>Keep conversation</button>
        <button className="trace-control is-primary" type="button" disabled={pending} onClick={() => {
          if (chat.editMessage(editingIndex)) { setEditingIndex(null); setHighlightedTurn(null); followLatest.current = true; inputRef.current?.focus(); }
        }}>Edit message</button>
      </div>}
      <div ref={messagesRef} hidden={historyOpen} className={`ai-sidebar-messages${messages.length === 0 && !sent ? " is-empty" : ""}`}
        onScroll={({ currentTarget }) => {
          if (historyOpen) return;
          const latest = currentTarget.scrollHeight - currentTarget.clientHeight - currentTarget.scrollTop < 72;
          followLatest.current = findOpen && Boolean(findQuery.trim()) ? false : latest;
          setShowLatest(!latest);
        }}>
        <div role="log" aria-label="Conversation" aria-relevant="additions">
          <ol className="ai-sidebar-transcript" role="list">
            {conversation.map((message, index) =>
              <li key={message.turnId ? `${message.turnId}-${message.role}` : index} className={`ai-sidebar-message ai-sidebar-${message.role}`}
                data-chat-message-index={index} data-search-active={matchingMessage === index ? "true" : undefined}
                id={message.role === "user" && message.turnId ? `workshape-chat-turn-${message.turnId}` : undefined}
                tabIndex={message.role === "user" && message.turnId ? -1 : undefined}
                data-highlighted={Boolean(highlightedTurn && message.turnId === highlightedTurn.id)}>
                {message.role === "assistant" && <span className="ai-sidebar-avatar" aria-hidden="true"><AssistantMark /></span>}
                <div className="ai-sidebar-turn"><strong>{message.role === "user" ? "You" : "Workshape"}{message.role === "user" && message.table && <small> · {message.table.title}</small>}
                  {(message.failed || message === sent && error) && <small> · Reply failed</small>}
                  {message.workspaceHandoff && <small> · Workspace handoff</small>}
                  {message.promptPilot && <small> · Prompt pilot</small>}</strong>
                  <div className="ai-sidebar-bubble"><p>{chatSearchParts(message.content, findQuery).map((part, index) => part.match ? <mark key={index}>{part.text}</mark> : part.text)}</p>
                    {message.attachments?.length ? <ul className="ai-chat-file-labels" aria-label="Attached files">
                      {message.attachments.map((name, index) => <li key={index}>{name}</li>)}
                    </ul> : null}
                    {message.clarification && message.turnId && questionTurnId === message.turnId && message.clarification.choices.length > 0 &&
                      <div className="ai-chat-choices" role="group" aria-label="Suggested answers">
                        {message.clarification.choices.map((choice) =>
                          <button key={choice} className="trace-control" type="button" disabled={pending}
                            onClick={() => void sendMessage({ kind: "choice", turnId: message.turnId!, text: choice })}>{choice}</button>)}
                      </div>}
                    <ChatActions message={message} actorId={actorId} />
                  </div>
                  <div className="ai-chat-reply-tools">
                    <ChatMessageControls key={`${conversationId}:${message.turnId ?? index}:${message.role}`} content={message.content} user={message.role === "user"}
                      disabled={pending} onEdit={message.role === "user" && (message !== sent || error) ? () => setEditingIndex(index) : undefined} />
                    {message.role === "assistant" && <>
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
                    </>}
                  </div>
                </div>
              </li>)}
          </ol>
        </div>
        {!aiAvailable && <div className="ai-sidebar-welcome">
          {home ? <h1>Welcome, {firstName}.</h1> : <strong>AI provider setup required</strong>}
          <p>{canConfigureAi ? "Add an OpenAI API key in Administration to enable chat." : "Ask your HR function owner to connect an AI provider."}</p>
          <div className="ai-sidebar-starters" aria-label="Available actions">
            {home && <Link href="/maps">Map a process <span aria-hidden="true">→</span></Link>}
            <Link href="/processes">Browse request forms <span aria-hidden="true">→</span></Link>
            <Link href="/work">View my work <span aria-hidden="true">→</span></Link>
            <Link href="/tools">Browse tools <span aria-hidden="true">→</span></Link>
            {canConfigureAi && <Link href="/admin#admin-ai-title">Configure AI provider <span aria-hidden="true">→</span></Link>}
          </div>
          {home && homeWork}
        </div>}
        {error && <div className="chat-recovery" role="group" aria-label="Reply recovery">
          <div role="alert"><strong>{error.title}</strong><p>{error.message}</p></div>
          {error.needsFiles && <p>Previously attached: {sent?.attachments?.join(", ")}</p>}
          {draft.trim() && draft.trim() !== sent?.content && <p>Your follow-up draft is kept in the composer.</p>}
          <div className="chat-recovery-actions">
            {error.signIn && <Link className="trace-control is-primary" href="/login">Sign in again</Link>}
            {error.needsFiles && aiAvailable && <button type="button" className="trace-control" onClick={() => fileInputRef.current?.click()}>Reattach files</button>}
            {sent && error.retryable && <button type="button" className="trace-control is-primary"
              disabled={!aiAvailable || Boolean(error.needsFiles && !files.length)} onClick={() => void sendMessage({ kind: "retry" })}>
              {sent.choiceFor ? "Retry answer" : "Retry message"}
            </button>}
            {canConfigureAi && error.provider && <Link className="trace-control" href="/admin#admin-ai-title">AI provider settings</Link>}
          </div>
        </div>}
        {pending && <div className="ai-sidebar-thinking" role="status"><span className="ai-sidebar-avatar" aria-hidden="true"><AssistantMark /></span><span>Workshape is replying…</span></div>}
      </div>
      {showLatest && !historyOpen && <div className="chat-latest-control"><button type="button" onClick={() => {
        setFindState(null);
        const transcript = messagesRef.current;
        followLatest.current = true;
        if (transcript) transcript.scrollTop = transcript.scrollHeight;
        setShowLatest(false);
        requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
      }}>Latest message <span aria-hidden="true">↓</span></button></div>}
      {aiAvailable && <div className="ai-sidebar-bottom" hidden={historyOpen || findOpen}>
        {home && !conversation.length && !table && <div className="home-intro"><Greeting name={firstName} /><h1>What would you like to <span>work on?</span></h1></div>}
        {chatScoringAvailable && !table && !files.length && <label className="ai-chat-score-control">
          <input type="checkbox" checked={assessReplies} onChange={(event) => chat.update({ assessReplies: event.target.checked })} />
          <span>Score app links with Jev <small>Named app lookups only. Jev sees generic link labels.</small></span>
        </label>}
        {table && <div className="ai-table-context">
          <div><strong>{table.title}</strong><small>Table and column descriptions</small></div>
          <button type="button" className="button button-text" disabled={pending}
            onClick={() => { chat.update({ table: null, sent: null, error: null }); inputRef.current?.focus(); }}>Clear context</button>
        </div>}
        {fileError && <p className="ai-chat-feedback-error" role="alert">{fileError}</p>}
        {queuedFiles.length > 0 && <>
          <ul className="ai-chat-file-queue" aria-label="Files to send">
            {queuedFiles.map((file, index) => <li key={index}>
              <span title={file.name}>{file.name}</span>
              <button type="button" aria-label={`Remove ${file.name}`} disabled={pending} onClick={() => {
                chat.update({ files: files.filter((_, position) => position !== index) });
                setFileError("");
                inputRef.current?.focus({ preventScroll: true });
              }}>×</button>
            </li>)}
          </ul>
          <p className="ai-chat-file-hint">File text goes to the AI provider when you send this message.</p>
        </>}
        <form onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <label className="sr-only" htmlFor="ai-sidebar-input">Message Workshape</label>
          <textarea id="ai-sidebar-input" ref={inputRef} autoFocus={home} rows={1} maxLength={1000} value={draftInFlight ? "" : draft}
            aria-describedby="ai-sidebar-hint"
            onChange={(event) => chat.update({ draft: event.target.value, draftInFlight: false })}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            } }} placeholder={pending ? "Write your next message…" : table ? "Ask about this table…" : home && !conversation.length ? "Ask a question, find a form, or describe a process…" : "Message Workshape…"} required={!queuedFiles.length} />
          {!table && <>
            <input ref={fileInputRef} type="file" accept={chatFileExtensions.join(",")} multiple hidden onChange={(event) => {
              if (event.currentTarget.files) attachFiles(event.currentTarget.files);
              event.currentTarget.value = "";
            }} />
            <small className="sr-only" id="ai-chat-file-types">Up to 3 PDF, Word, Excel, CSV or text files, 4 MB total.</small>
            <button className="ai-chat-attach" type="button" aria-label="Attach files" aria-describedby="ai-chat-file-types"
              title="Attach files" disabled={pending}
              onClick={() => fileInputRef.current?.click()}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m20 11-8.2 8.2a4.5 4.5 0 0 1-6.4-6.4l8.6-8.6a3 3 0 0 1 4.2 4.2L9.6 17a1.5 1.5 0 0 1-2.1-2.1L15 7.4" />
              </svg>
            </button>
          </>}
          {canCreate && !table && !files.length && !pending && draft.trim() && <ChatPromptCoach key={draft} draft={draft} apply={suggest} />}
          <small className="sr-only" id="ai-sidebar-hint">Enter to send. Shift and Enter for a new line.</small>
          <small className="ai-chat-compose-hint" aria-hidden="true">{pending ? "Send when the reply is ready" : "Shift + Enter for a new line"}</small>
          <button type="submit" disabled={pending || (!draft.trim() && !queuedFiles.length)} aria-label="Send message" title="Send message">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
          </button>
        </form>
        {home && !conversation.length && !table && <div className="home-shortcuts">
          <MapDraftLink actorId={actorId} brief={{ description: draft, files: queuedFiles }}><Workflow size={16} /> Map a process</MapDraftLink>
          <Link href="/processes"><FileText size={16} /> Browse request forms</Link>
          <Link href="/tools"><Wrench size={16} /> Find a tool</Link>
        </div>}
        {home && !conversation.length && !table && homeWork}
      </div>}
      {draggingFiles && <div className="ai-chat-drop-overlay" aria-hidden="true">
        <strong>Drop files to attach</strong>
        <span>PDF, Word, Excel, CSV or text · 4 MB total</span>
      </div>}
    </dialog>;
  return <AssistantContext.Provider value={{ open, toggle, openTurn, openTable, pending, homePanel: home ? panel : null,
    openChat: (trigger, id) => {
      if (id ? !chat.openConversation(id) : !chat.newConversation()) return;
      finishConversationTransition();
      if (!open) toggle(trigger);
    },
    getTurnMessages: (turnId) => conversation.filter((message) => message.turnId === turnId).map(({ role, content }) => ({ role, content })) }}>
    {children}
    {!home && panel}
  </AssistantContext.Provider>;
}
