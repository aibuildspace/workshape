"use client";

import Link from "next/link";
import ReportMessage, { ReportStarters } from "./question-tool";
import { answerQuery, queryReport, recheckReport, replayFor, type ReportContext, type ReportQuery, type ReportReply } from "./report-chat";
import type { AnalysisContext } from "@/lib/assistant-analysis";
import { useRouter } from "next/navigation";
import { mapEnhancement } from "@/lib/map-enhancement";
import { hasUnsavedDraft } from "./use-unsaved-draft-warning";
import { ChartColumn, FileText, MessageSquare, Plus, ShieldCheck, Sparkles, Workflow, Wrench } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { FirstPaint } from "./first-paint";
import { MapDraftLink, prepareMapBrief } from "./map-draft-link";
import { Brand } from "./brand";
import { Greeting } from "./greeting";
import { ChatReportingLine } from "./chat-reporting-line";
import { ChatJobTitles } from "./chat-job-titles";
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
import { ChatReplyReview } from "./chat-reply-review";
import { finishChatDraft, getServerChatSnapshot, getWorkspaceChat, noChatFiles, type ChatMessage, type ChatTable } from "./workshape-chat-state";

const AssistantContext = createContext<{
  open: boolean;
  toggle: (trigger: HTMLButtonElement) => void;
  currentReport: {current:ReportContext|null};
  explain: (context:ReportContext,trigger:HTMLButtonElement)=>void;
  openTable: (table: ChatTable, trigger: HTMLButtonElement) => void;
  pending: boolean;
  getTurnMessages: (turnId: string) => Pick<ChatMessage, "role" | "content">[];
  openTurn: (turnId: string, trigger: HTMLButtonElement) => void;
  homePanel: ReactNode;
  startNewChat: () => boolean;
} | null>(null);

function AssistantMark() {
  return <svg className="ai-assistant-mark" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M5.5 15a6.5 6.5 0 0 1 13 0Z" />
    <path d="M3 18.5h18M12 3v2M4 6.5 5.5 8m13 0L20 6.5" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
  </svg>;
}

export function AiHome() {
  return useContext(AssistantContext)?.homePanel ?? null;
}

// Only the brand starts fresh. Ordinary Home navigation keeps the current conversation.
export function DaywideHomeLink({actorId}:{actorId?:string}) {
  const assistant=useContext(AssistantContext);
  return <Link href="/" aria-label="Daywide home" aria-disabled={assistant?.pending} title={assistant?.pending ? "Wait for the reply before starting a new chat" : actorId ? "Daywide home · New chat" : "Daywide home"}
    onNavigate={event=>{
      if (!actorId) return;
      // Processes has a separate composer, but shares the account's workspace chat store.
      const started=assistant ? assistant.startNewChat() : getWorkspaceChat(actorId).newConversation();
      if (!started || assistant?.homePanel) event.preventDefault();
    }}><Brand /></Link>;
}

export function MapChatLinks({ actorId, onOpen }: { actorId: string; onOpen: () => void }) {
  const chat = getWorkspaceChat(actorId);
  const { conversations, pending } = useSyncExternalStore(chat.subscribe, chat.getSnapshot, getServerChatSnapshot);
  function resume(id?: string) {
    if (id ? !chat.openConversation(id,recheckReport) : !chat.newConversation()) return false;
    onOpen();
    return true;
  }
  return <details className="map-group" open>
    <summary>Recent chats</summary>
    <Link href="/" aria-disabled={pending} onNavigate={(event) => { if (!resume()) event.preventDefault(); }}>
      <Plus /> New chat</Link>
    {conversations.slice(0, 6).map((item) => <Link key={item.id} href="/" aria-disabled={pending}
      title={item.title} onNavigate={(event) => { if (!resume(item.id)) event.preventDefault(); }}>
      <MessageSquare /><span>{item.title}</span></Link>)}
  </details>;
}

export function AskDaywideButton({ compact = false }: { compact?: boolean }) {
  const assistant = useContext(AssistantContext);
  if (!assistant) return null;
  return <button type="button" className={compact ? "ai-sidebar-toggle" : "button button-secondary ask-daywide-button"}
    aria-label={compact ? "Ask Daywide" : undefined} aria-expanded={assistant.open} aria-controls="ai-sidebar"
    onClick={(event) => assistant.toggle(event.currentTarget)}>
    <span className="ai-sidebar-sparkle" aria-hidden="true"><AssistantMark /></span>
    <span>Ask<span className="ai-toggle-full-label"> Daywide</span></span>
  </button>;
}

export function ExplainReportButton({context,disabled}:{context:ReportContext;disabled?:boolean}) {
  const assistant=useContext(AssistantContext);
  const current=assistant?.currentReport;
  useEffect(()=>{
    if (!current || disabled) return;
    current.current=context;
    return ()=>{if (current.current===context) current.current=null;};
  },[current,context,disabled]);
  if (!assistant) return null;
  return <button type="button" className="button button-secondary" aria-controls="ai-sidebar"
    disabled={disabled || assistant.pending} onClick={e=>assistant.explain(context,e.currentTarget)}>
    <ChartColumn size={15} aria-hidden="true"/>Explain this report
  </button>;
}

export function AskAboutTableButton({ model, title, disabled }: ChatTable & { disabled?: boolean }) {
  const assistant = useContext(AssistantContext);
  if (!assistant) return null;
  return <button type="button" className="button button-secondary ask-daywide-button" aria-controls="ai-sidebar" aria-label="Ask about this table"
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

function nearEnd(transcript:HTMLElement) {
  return transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 72;
}

function shouldShowLatest(transcript:HTMLElement) {
  if (nearEnd(transcript)) return false;
  const answer=transcript.querySelector(".ai-sidebar-transcript > li:last-child :is(.aq-tool,.chat-titles)");
  return !answer || answer.getBoundingClientRect().top >= transcript.getBoundingClientRect().bottom;
}

export function AiWorkspace({ actorId, canCreate, canConfigureAi, aiAvailable, chatScoringAvailable, home = false, firstName, homeWork, children }: {
  actorId: string; canCreate: boolean; canConfigureAi: boolean; aiAvailable: boolean;
  chatScoringAvailable: boolean; home?: boolean; firstName: string; homeWork: ReactNode; children: ReactNode;
}) {
  const chat = getWorkspaceChat(actorId);
  const router = useRouter();
  const snapshot = useSyncExternalStore(chat.subscribe, chat.getSnapshot, getServerChatSnapshot);
  const { messages, draft, draftInFlight, sent, files, pending, error, table, questionTurnId, assessReplies, conversations, conversationId, title, storageError } = snapshot;
  const [showLatest, setShowLatest] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [findState, setFindState] = useState<{ conversationId: string; query: string; selected: number } | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [open, setOpen] = useState(home);
  const currentReport=useRef<ReportContext|null>(null);
  const [reportsOpen,setReportsOpen]=useState(false);
  const [reviewing,setReviewing]=useState<number|null>(null);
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
      const last=messages.at(-1);
      const question=(last?.reportTurn || last?.titleDraft || last?.reportingDraft) && last.turnId && !sent && !pending ?
        document.getElementById("workshape-chat-turn-"+last.turnId) : null;
      if (question) {
        const anchor=question.clientHeight > transcript.clientHeight/3 ? question.nextElementSibling ?? question : question;
        transcript.scrollTop+=anchor.getBoundingClientRect().top-transcript.getBoundingClientRect().top-10;
      }
      else transcript.scrollTop=transcript.scrollHeight;
      setShowLatest(false);
    } else setShowLatest(shouldShowLatest(transcript));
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
    setShowLatest(shouldShowLatest(transcript));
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
  }, [open, aiAvailable, draft, pending, historyOpen, findOpen, reportsOpen]);

  function dismiss(restoreFocus = true) {
    panelRef.current?.close();
    setReportsOpen(false);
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
    setReportsOpen(false);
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
    if (!chat.newConversation()) return false;
    finishConversationTransition();
    return true;
  }
  function openSavedConversation(id: string, query?: string) {
    if (chat.openConversation(id,recheckReport)) {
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
    if (reportsOpen) setReportsOpen(false);
    else if (editingIndex !== null) { setEditingIndex(null); inputRef.current?.focus(); }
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

  function explain(context:ReportContext,trigger:HTMLButtonElement) {
    if (chat.getSnapshot().pending) return;
    toggleRef.current=trigger;
    setOpen(true);
    chat.update({open:true,table:null});
    chooseReport("Explain this report.",context);
  }

  function openTable(selection: ChatTable, trigger: HTMLButtonElement) {
    setReportsOpen(false);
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
    setReportsOpen(false);
    setHistoryOpen(false);
    setFindState(null);
    toggleRef.current = trigger;
    followLatest.current = false;
    setHighlightedTurn({ id: turnId });
    setOpen(true);
    chat.update({ open: true });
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

  async function sendReport(question:string,query:ReportQuery,refresh?:ChatMessage) {
    const current=chat.getSnapshot();
    if (current.pending) return;
    setReportsOpen(false);
    setFindState(null);
    setHistoryOpen(false);
    setHighlightedTurn(null);
    followLatest.current=!refresh;
    const turnId=refresh?.turnId ?? crypto.randomUUID();
    const user:ChatMessage={role:"user",content:question,turnId,reportTurn:true};
    chat.update({pending:true,error:null,questionTurnId:null,draftInFlight:false,
      sent:refresh ? null : {...user,files:noChatFiles}});
    let result:ReportReply;
    try {
      result=await queryReport(query,aiAvailable);
    } catch {
      result={content:"I couldn’t load this report. Check your connection and try again.",error:true,retry:query};
    }
    const latest=chat.getSnapshot();
    const reply=reportMessage(result,turnId);
    chat.update({messages:refresh ? latest.messages.map(m=>m.role==="assistant" && m.turnId===turnId ? reply : m) : [...latest.messages,user,reply],
      sent:null,pending:false,completedTurns:latest.completedTurns+(refresh ? 0 : 1),
      ...finishChatDraft(latest,!result.error)});
  }

  function reportMessage(result:ReportReply,turnId?:string):ChatMessage {
    const replay=result.answer ? replayFor(result.answer) : undefined;
    const reply:ChatMessage={role:"assistant",turnId,reportTurn:true,reportReply:result,reportReplay:replay,
      content:result.answer ? replay ? "Refresh this report to see current figures." : "Ask again to see the current report." :
        result.choices?.length ? "Choose a report or ask again to see the available records." : result.content};
    return reply;
  }

  function chooseReport(question:string,query:ReportQuery) {
    if (aiAvailable) void sendMessage({kind:"analysis",text:question,query});
    else void sendReport(question,query);
  }

  async function sendMessage(input: {kind:"analysis";text:string;query?:ReportQuery} | { kind: "draft" } | { kind: "choice"; turnId: string; text: string } | { kind: "retry" } = { kind: "draft" }) {
    setHistoryOpen(false);
    let current = chat.getSnapshot();
    if (input.kind === "retry" && !current.error?.retryable) return;
    if (input.kind === "retry" && current.error?.needsFiles && !current.files.length) return;
    const attachments = input.kind === "retry" ? current.error?.needsFiles ? current.files : current.sent?.files ?? noChatFiles :
      input.kind === "draft" && !current.table ? current.files : noChatFiles;
    const question = input.kind === "choice" || input.kind==="analysis" ? input.text : input.kind === "retry" ? current.sent?.content :
      current.draft.trim() || (attachments.length ? "Summarise the attached files." : "");
    if (!aiAvailable || !question || current.pending) return;
    setReportsOpen(false);
    const prior=current.messages.at(-1)?.reportReply;
    const scope:ReportQuery|null=input.kind==="analysis" ? input.query ?? currentReport.current :
      prior?.answer ? answerQuery(prior.answer) : currentReport.current;
    const analysisContext:AnalysisContext|undefined=current.table || attachments.length || input.kind==="choice" ? undefined :
      input.kind==="retry" ? current.sent?.analysisContext :
      input.kind!=="analysis" && prior?.context ? prior.context :
      scope ? {view:{report:scope.report,definition:scope.definition},highlightedGroup:scope.highlightedGroup} : undefined;
    if (current.table && mapEnhancement(question)) {
      chat.update({ table: null });
      current = chat.getSnapshot();
    }
    const location = window.location.href;
    const currentMapId = /^\/modules\/[^/]+\/maps\/([a-f0-9-]{36})$/i.exec(window.location.pathname)?.[1];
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
    chat.update({ sent: { ...userMessage, choiceFor, files: attachments, analysisContext }, pending: true, error: null,
      draftInFlight: !choiceFor && current.draft.trim() === question });
    // Table permissions can change between turns. Send fresh metadata with the current question.
    const previousMessages = current.table ? [] : current.messages.filter((message) => !message.table && !message.reportTurn);
    const history = [...previousMessages, userMessage]
      .slice(-8).map(({ role, content, clarification }) => ({ role, content,
        ...(role === "assistant" && clarification?.reason === "department" ? { mapDepartmentChoices: clarification.choices } : {}) }));
    let displayed: ChatMessage | undefined;
    setReviewing(null);
    function showReply(result: ChatReplyPayload, scoring: boolean) {
      if (displayed || (result.source !== "ai" && result.source !== "workspace") || typeof result.answer !== "string") return;
      if (result.reportReply) {
        const value=result.reportReply;
        if (value.answer && scope?.definition?.source===value.answer.data.definition.source)
          value.answer.label=scope.label;
        displayed=reportMessage(value,turn.id);
        const latest=chat.getSnapshot();
        chat.update({messages:[...latest.messages,{...userMessage,reportTurn:true},displayed],pending:false,sent:null,
          context:current.context,questionTurnId:null,...finishChatDraft(latest,true),completedTurns:turn.number});
        return;
      }
      // Only a fresh, server-resolved edit starts work. Replaying history must never generate a proposal.
      const edit = result.source === "workspace" && result.createMap?.mapId ? result.createMap : null;
      const start = edit && location === window.location.href && !hasUnsavedDraft();
      const reply: ChatMessage = {
        conversationContext: result.conversationContext ?? undefined,
        role: "assistant", content: result.answer, turnId: turn.id, table: current.table ?? undefined, links: result.links,
        workspaceHandoff: result.source === "workspace" && !result.namedAppLinkCorrected ? true : undefined,
        namedAppLinkCorrected: result.namedAppLinkCorrected,
        promptPilot: result.promptPilot,
        destinations: result.destinations, showWorkQueue: result.showWorkQueue, clarification: result.clarification ?? undefined,
        replyTraceId: result.traceId ?? undefined, checks: result.checks, assessment: scoring ? "pending" : undefined,
        createProcessDescription: canCreate ? result.createProcessDescription ?? undefined : undefined,
        createMap: start ? undefined : result.createMap ?? undefined, openLandscape: result.openLandscape,
        openAgentBuilderDomainId: result.openAgentBuilderDomainId ?? undefined,
        openTemplateSetupDomainId: result.openTemplateSetupDomainId ?? undefined,
        departmentRename: result.departmentRename ?? undefined,
        reportingDraft: canCreate ? result.reportingDraft : undefined,
        titleDraft: canCreate ? result.titleDraft : undefined,
      };
      if (edit && !start) reply.content = "Finish your current work, then preview the improvements in Map chat.";
      displayed = reply;
      const latest = chat.getSnapshot();
      chat.update({ messages: [...latest.messages, userMessage, reply], pending: false, sent: null,
        context: result.conversationContext ?? (latest.context.task || current.table ? latest.context : { ...latest.context, task: userMessage.content }),
        ...finishChatDraft(latest, true), completedTurns: turn.number,
        files: !choiceFor && current.files === attachments ? noChatFiles : current.files,
        questionTurnId: reply.clarification ? turn.id ?? null : null });
      if (start) {
        if (home) chat.update({ open: false });
        else dismiss(false);
        router.push(prepareMapBrief(actorId, { ...edit, files: [] }));
      }
    }

    function showAssessment(assessment: ChatMessage["assessment"]) {
      const latest = chat.getSnapshot();
      if (!displayed || !latest.messages.includes(displayed)) return;
      const revised = { ...displayed, assessment: latest.assessReplies ? assessment : undefined };
      chat.update({ messages: latest.messages.map((message) => message === displayed ? revised : message) });
      displayed = revised;
    }

    try {
      const json = JSON.stringify({ messages: history, analysisContext, currentMapId, context: current.table ? undefined : current.context, chatTurn: turn, tableModel: current.table?.model,
        assessReply: chatScoringAvailable && current.assessReplies && !current.table && !attachments.length });
      const form = attachments.length ? new FormData() : null;
      if (form) {
        form.set("message", json);
        attachments.forEach((file) => form.append("file", file));
      }
      const response = await fetch("/api/home-chat", { method: "POST",
        headers: form ? { "x-workshape-chat-actor": actorId } : { "Content-Type": "application/json", Accept:chatEventsType }, body: form ?? json });
      if (response.ok && response.headers.get("content-type")?.startsWith(chatEventsType)) {
        let failed=false;
        await readChatEvents(response, (event) => {
          if (event.type==="review") setReviewing(event.groups);
          if (event.type==="error") {
            failed=true;
            chat.update({pending:false,...finishChatDraft(chat.getSnapshot(),false),error:chatResponseError(event.status,event.error)});
          }
          if (event.type === "reply") showReply(event.reply, !event.reply.reportReply);
          if (event.type === "assessment") showAssessment(event.assessment);
        });
        if (!displayed && !failed) throw new Error("Chat reply missing from stream");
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
      setReviewing(null);
      if (displayed?.assessment === "pending") showAssessment({ status: "unavailable", score: null, reason: null });
    }
  }

  const queuedFiles = table || (pending && sent?.files === files) ? noChatFiles : files;

  const dataButton=<button type="button" className="aq-launch" disabled={pending} aria-expanded={reportsOpen}
    onClick={()=>setReportsOpen(!reportsOpen)}><ChartColumn size={15} aria-hidden="true"/>Explore reports</button>;
  const analyseButton=!files.length && <button type="button" className="chat-analyse" disabled={pending}
    onClick={()=>void sendMessage({kind:"analysis",text:"Analyse my data and show me what stands out."})}>
    <Sparkles size={16} aria-hidden="true"/>Analyse my data</button>;
  const starters=reportsOpen && <ReportStarters choose={chooseReport} disabled={pending}/>;
  const panel = <dialog ref={panelRef} id="ai-sidebar" className={`ai-sidebar${home ? " ai-home" : ""}`} open={home || undefined} aria-label="Ask Daywide"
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
      <div className="ai-sidebar-header">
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
          followLatest.current = !(findOpen && findQuery.trim()) && nearEnd(currentTarget);
          setShowLatest(shouldShowLatest(currentTarget));
        }}>
        <div role="log" aria-label="Conversation" aria-relevant="additions">
          <ol className="ai-sidebar-transcript" role="list">
            {conversation.map((message, index) =>
              <li key={message.turnId ? `${message.turnId}-${message.role}` : index} className={`ai-sidebar-message ai-sidebar-${message.role}`}
                data-chat-message-index={index} data-search-active={matchingMessage === index ? "true" : undefined}
                id={message.role === "user" && message.turnId ? `workshape-chat-turn-${message.turnId}` : undefined}
                tabIndex={message.role === "user" && message.turnId ? -1 : undefined}
                data-highlighted={Boolean(highlightedTurn && message.turnId === highlightedTurn.id)}>
                <div className="ai-sidebar-turn"><strong className={message.role==="user" && !message.table && !message.failed && !(message===sent && error) ? "sr-only" : undefined}>
                  {message.role === "user" ? "You" : "Daywide"}{message.role === "user" && message.table && <small> · {message.table.title}</small>}
                  {(message.failed || message === sent && error) && <small> · Reply failed</small>}
                  {message.workspaceHandoff && <small> · Workspace handoff</small>}
                  {message.promptPilot && <small> · Prompt pilot</small>}</strong>
                  {message.reportReply?.answer ? <ReportMessage answer={message.reportReply.answer} disabled={pending}
                    choose={chooseReport} refresh={()=>void sendReport("",answerQuery(message.reportReply!.answer!),message)}/> :
                  <div className="ai-sidebar-bubble" data-replay={!message.reportReply && message.reportReplay ? "true" : undefined}>
                    {!message.reportReply && message.reportReplay && <strong><ChartColumn size={16} aria-hidden="true"/>Report analysis</strong>}
                    <p role={message.reportReply?.error ? "alert" : undefined}>
                      {chatSearchParts(message.reportReply?.content ?? message.content, findQuery).map((part, index) =>
                        part.match ? <mark key={index}>{part.text}</mark> : part.text)}
                    </p>
                    {!!message.reportReply?.choices?.length && <div className="ai-chat-choices">
                      {message.reportReply.choices.map(({title,question,query},i)=><button type="button" key={i}
                        className="trace-control" disabled={pending} onClick={()=>chooseReport(question,query)}>{title}</button>)}
                    </div>}
                    {message.reportReply?.retry && <button className="trace-control" type="button" disabled={pending}
                      onClick={()=>void sendReport("",message.reportReply!.retry!,message)}>Retry report</button>}
                    {!message.reportReply && message.reportReplay && <button type="button" className="trace-control" disabled={pending}
                      onClick={()=>void sendReport("",message.reportReplay!,message)}>Refresh data</button>}
                    {message.attachments?.length ? <ul className="ai-chat-file-labels" aria-label="Attached files">
                      {message.attachments.map((name, index) => <li key={index}>{name}</li>)}
                    </ul> : null}
                    {message.clarification && message.turnId && questionTurnId === message.turnId && message.clarification.choices.length > 0 &&
                      <div className="ai-chat-choices" role="group" aria-label="Suggested answers">
                        {message.clarification.choices.map((choice) =>
                          <button key={choice} className="trace-control" type="button" disabled={pending}
                            onClick={() => void sendMessage({ kind: "choice", turnId: message.turnId!, text: choice })}>{choice}</button>)}
                      </div>}
                    {message.reportingDraft && canCreate && <ChatReportingLine draft={message.reportingDraft} actorId={actorId}
                      finish={content => {
                        const latest = chat.getSnapshot();
                        chat.update({messages: latest.messages.map(item => item.reportingDraft === message.reportingDraft ?
                          {...item, reportingDraft: undefined, content} : item)});
                      }}/>}
                    {message.titleDraft && canCreate && <ChatJobTitles draft={message.titleDraft} actorId={actorId}
                      finish={content => {
                        const latest = chat.getSnapshot();
                        chat.update({messages: latest.messages.map(item => item.titleDraft === message.titleDraft ?
                          {...item, titleDraft: undefined, content} : item)});
                      }}/>}
                    <ChatActions message={message} actorId={actorId} />
                  </div>}
                  {!(message.reportTurn && message.role==="assistant") && <div className="ai-chat-reply-tools">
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
                                "Daywide replaced an app link that didn’t match your request." : "An unavailable app link was removed."}</li>}
                            {message.checks.workspaceActions !== "skipped" && <li>{message.checks.workspaceActions === "passed" ?
                              "Suggested workspace actions verified." : "An unavailable workspace action was removed."}</li>}
                          </ul>
                        </details>}
                    </>}
                  </div>}
                </div>
              </li>)}
          </ol>
        </div>
        {!home && empty && <div className="home-intro chat-side-intro">
          <Greeting name={firstName}/><h3>What would you like to <span>work on?</span></h3>
          <div className="home-shortcuts">{analyseButton}</div>
        </div>}
        {!aiAvailable && !conversation.length && <div className="ai-sidebar-welcome">
          {home ? <h1>Welcome, {firstName}.</h1> : <strong>Work without chat</strong>}
          {!home && <p>{canConfigureAi ? "Connect a provider in Administration to enable chat." : "A function owner can enable chat. You can still open your work and tools."}</p>}
          <div className="ai-sidebar-starters" aria-label="Available actions">
            {dataButton}
            {home && <Link href="/maps">Map a process <span aria-hidden="true">→</span></Link>}
            <Link href="/processes">Browse request forms <span aria-hidden="true">→</span></Link>
            <Link href="/work">View my work <span aria-hidden="true">→</span></Link>
            <Link href="/tools">Browse tools <span aria-hidden="true">→</span></Link>
            {canConfigureAi && <Link href="/admin#admin-ai-title">Configure AI provider <span aria-hidden="true">→</span></Link>}
          </div>
          {starters}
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
        {pending && <div className="ai-sidebar-thinking" role="status"><span>{reviewing!==null ? reviewing ? `Reviewing totals and ${reviewing} ${reviewing===1 ? "group" : "groups"}…` : "Checking report coverage…" : aiAvailable ? "Thinking…" : "Loading report…"}</span></div>}
      </div>
      {showLatest && !historyOpen && <div className="chat-latest-control"><button type="button" onClick={() => {
        setFindState(null);
        const transcript = messagesRef.current;
        followLatest.current = true;
        if (transcript) transcript.scrollTop = transcript.scrollHeight;
        setShowLatest(false);
        requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
      }}>Latest message <span aria-hidden="true">↓</span></button></div>}
      {!aiAvailable && !!conversation.length && !historyOpen && !findOpen && <div className="ai-sidebar-bottom">
        {starters}<div className="aq-chat-tools">{dataButton}<small>AI is offline. Quick questions are available.</small></div>
      </div>}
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
        {!table && !files.length && starters}
        <form onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <label className="sr-only" htmlFor="ai-sidebar-input">Message Daywide</label>
          <textarea id="ai-sidebar-input" ref={inputRef} autoFocus={home} rows={1} maxLength={1000} value={draftInFlight ? "" : draft}
            aria-describedby="ai-sidebar-hint"
            onChange={(event) => {setReportsOpen(false);chat.update({ draft: event.target.value, draftInFlight: false });}}
            onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            } }} placeholder={pending ? "Write your next message…" : table ? "Ask about this table…" : !conversation.length ? "Ask about your data, tools, forms or processes…" : "Ask a follow-up or start another topic…"} required={!queuedFiles.length} />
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
          {!table && !files.length && <button type="button" className="aq-inline-reports"
            title="Explore reports" aria-label="Explore reports" aria-expanded={reportsOpen} disabled={pending}
            onClick={()=>setReportsOpen(!reportsOpen)}><ChartColumn size={16} aria-hidden="true"/>Explore reports</button>}
          <small className="sr-only" id="ai-sidebar-hint">Enter to send. Shift and Enter for a new line.</small>
          <small className="ai-chat-compose-hint" aria-hidden="true">{pending ? "Send when the reply is ready" : "Shift + Enter for a new line"}</small>
          <button type="submit" disabled={pending || (!draft.trim() && !queuedFiles.length)} aria-label="Send message" title="Send message">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6" /></svg>
          </button>
        </form>
        {!table && !files.length && (reportsOpen || !conversation.length) &&
          <small className="aq-privacy"><ShieldCheck size={14} aria-hidden="true"/>AI reviews totals and up to 20 groups. Group names and records stay in Daywide.</small>}
        {home && !conversation.length && !table && <div className="home-shortcuts">
          {analyseButton}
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
  return <AssistantContext.Provider value={{ open, toggle, openTurn, openTable, currentReport, explain, pending, startNewChat, homePanel: home ? panel : null,
    getTurnMessages: (turnId) => conversation.filter((message) => message.turnId === turnId).map(({ role, content }) => ({ role, content })) }}>
    {children}
    {!home && panel}
  </AssistantContext.Provider>;
}
