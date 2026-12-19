import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, CornerDownLeft, FileText, LoaderCircle, MessagesSquare, Paperclip, Reply, Sparkles, Square, X } from "lucide-react";
import { chatFileError, chatFileExtensions } from "@/lib/chat-file-limits";
import type { DepartmentMap } from "@/lib/department-map-schema";
import { compareDepartmentMaps } from "@/lib/department-map-comparison";
import type { MapSuggestionInput } from "@/lib/map-assistant";
import { MapAttachments, requestMapSuggestion, type MapSuggestion } from "./map-attachments";
import { MapDiscoveryReview, ProcessMapProposal } from "./process-map-proposal";

type Conversation = NonNullable<MapSuggestionInput["conversation"]>;
type Turn = Conversation["history"][number] & {
  filenames: string[]; revision: number; discovery?: MapSuggestion["discovery"];
  outcome?: "Applied to draft" | "Proposal dismissed";
};

// The editor owns the session so hiding chat, viewing the draft or changing
// panes doesn't lose the thread. Only the accepted map can be saved.
export function useProcessMapChat({ actorId, domainId, mapId, revision, map, dirty, suggestion }: {
  actorId: string; domainId: string; mapId: string | null; revision: number;
  map: DepartmentMap; dirty: boolean; suggestion?: MapSuggestion;
}) {
  const [turns, setTurns] = useState<Turn[]>(() => suggestion ? [{
    message: suggestion.description, reply: suggestion.reply, discovery: suggestion.discovery, revision, filenames: suggestion.filenames,
  }] : []);
  const [preview, setPreview] = useState(() => suggestion && { map: suggestion.map, offered: suggestion.map, revision, turn: 1 });
  const [message, setMessage] = useState("");
  const [question, setQuestion] = useState<string>();
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const stale = !!preview && (dirty || preview.revision !== revision);
  const blocked = stale || dirty;

  function finish(outcome: NonNullable<Turn["outcome"]>) {
    setPreview(undefined);
    setQuestion(undefined);
    setError("");
    setTurns((current) => current.map((turn, i) => i === current.length - 1 ? { ...turn, outcome } : turn));
  }

  function attach(next: File[]) {
    const problem = chatFileError(next);
    setError(problem ?? "");
    if (!problem) setFiles(next);
  }

  async function send(input = message) {
    const description = input.trim();
    if (blocked || request.current || !description) return;
    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    setError("");
    // A discarded proposal should never become the starting point for a new edit.
    const start = turns.findLastIndex((turn) => turn.outcome === "Proposal dismissed") + 1;
    const history = turns.slice(Math.max(start, turns.length - 6)).map(({ message, reply, question, suggestions }) =>
      ({ message, reply, question, suggestions }));
    try {
      const response = await requestMapSuggestion(actorId, domainId, {
        mapId, revision, description, conversation: { history, question, proposal: preview?.map },
      }, files, controller.signal);
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) { setError(result.error || "Could not send this message. Try again."); return; }
      setTurns((current) => [...current, {
        message: description, question, reply: result.reply, suggestions: result.suggestions, discovery: result.discovery, revision,
        filenames: files.map((file) => file.name),
      }]);
      // An answer-only turn leaves the most recent proposal intact.
      if (result.map && (!preview || compareDepartmentMaps(preview.map, result.map).hasChanges)) {
        setPreview(compareDepartmentMaps(map, result.map).hasChanges ? { map: result.map, offered: result.map, revision, turn: turns.length + 1 } : undefined);
      }
      setMessage(""); setFiles([]); setQuestion(undefined);
    } catch {
      if (!controller.signal.aborted) setError("Could not send this message. Your input is still here. Try again.");
    } finally {
      if (request.current === controller) { request.current = null; setSending(false); }
    }
  }

  // Advice can follow a resource check without replacing the preview.
  const report = preview ? turns.slice(preview.turn - 1).findLast((turn) => turn.discovery) : turns.at(-1);
  const discovery = !blocked && report?.revision === revision && !report.outcome ? report.discovery : undefined;
  // Keep the original choices available for re-selection. The edited preview
  // is the only map used by comparison, follow-up requests and Apply.
  function setStepResources(stepId: string, sourceIds: string[]) {
    if (blocked || sending || sourceIds.length > 5) return;
    const base = preview?.map ?? map;
    const next = { ...base, steps: base.steps.map((step) => step.id === stepId ? { ...step, sourceIds } : step) };
    setPreview({ map: next, offered: preview?.offered ?? map, revision, turn: preview?.turn ?? turns.length });
  }

  const hasChanges = !!preview && compareDepartmentMaps(map, preview.map).hasChanges;
  return { turns, discovery, proposal: preview?.map, offered: preview?.offered, hasChanges, setStepResources, previewTurn: preview?.turn,
    message, question, files, error, stale, blocked, sending,
    setMessage, setQuestion, send, finish, attach, stop: () => request.current?.abort() };
}

function UserMessage({ message, question, filenames }: Pick<Turn, "message" | "question" | "filenames">) {
  return <div className="map-chat-user">
    <span className="sr-only">You</span>
    {question && <blockquote>{question}</blockquote>}
    <p>{message}</p>
    {filenames.map((name, index) => <small key={index}><FileText />{name}</small>)}
  </div>;
}

export function ProcessMapChat({ chat, current, sources, onClose, onDismiss, onPreviewEdit }: {
  chat: ReturnType<typeof useProcessMapChat>; current: DepartmentMap;
  sources: { id: string; kind: string; name: string; href?: string }[];
  onClose: () => void; onDismiss: () => void; onPreviewEdit: () => void;
}) {
  const { turns, proposal, message, files, sending, error, question, blocked, stale } = chat;
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const questions = (proposal ?? current).questions;
  const starting = !turns.length && !sending;
  const hasSteps = !!current.steps.length;
  const starters = hasSteps ? [
    current.steps.length === 1 ? ["Complete process", "Complete this process from start to finish."] :
      ["Preview improvements", "Improve this process."],
    ["Find resources", "Find and link resources for each step. Flag any missing capabilities."],
    ["Check handoffs", "Check this map for missing owners or unclear handoffs. What should I clarify?"],
  ] : [
    ["Start with a trigger", "The process starts when "],
    ["Map a decision", "When a request comes in, the team checks whether "],
  ];

  useLayoutEffect(() => {
    const thread = log.current;
    if (!thread) return;
    // Keep the latest reply readable even when it has a long set of questions.
    const last = thread.querySelector<HTMLElement>(".map-chat-turn:last-of-type > :last-child");
    if (!last) { thread.scrollTop = 0; return; }
    const reveal = () => { thread.scrollTop = last.offsetTop - 12; };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(thread);
    return () => observer.disconnect();
  }, [turns.length, sending]);
  useEffect(() => {
    if (!sending && !blocked && window.matchMedia("(pointer: fine)").matches) composer.current?.focus({ preventScroll: true });
  }, [sending, blocked]);

  function quote(value?: string) {
    chat.setQuestion(value);
    composer.current?.focus();
  }

  function selectSuggestion(number: number) {
    chat.setMessage(`Preview suggestion ${number} only.`);
    quote();
    composer.current?.select();
  }

  return <section id="map-chat" className="map-chat" aria-label="Map chat">
    <header><MessagesSquare /><h2>Map chat</h2>
      <button className="map-icon" type="button" aria-label="Close map chat" title="View draft" onClick={onClose}><X /></button>
    </header>
    <div className="map-chat-thread" ref={log} tabIndex={0} role="log" aria-label="Map messages" aria-relevant="additions">
      {starting && <div className="map-chat-welcome">
        <span><Sparkles /></span>
        <h3>{hasSteps ? "What would you like to improve?" : "How does the process work?"}</h3>
        <p>{hasSteps ? "Ask about a step or describe a change to preview." :
          "Describe what starts the work, who handles it and what happens next."}</p>
        {!message && !question && !blocked && <div>{starters.map(([label, prompt]) =>
          <button type="button" key={label} onClick={() => { chat.setMessage(prompt); composer.current?.focus(); }}>{label}</button>)}</div>}
      </div>}
      {turns.map((turn, index) => <article className="map-chat-turn" key={index}>
        <UserMessage {...turn} />
        <div className="map-chat-reply">
          <strong><Sparkles />Daywide</strong>
          <p>{turn.reply}</p>
          {!!turn.suggestions?.length && <ol className="map-chat-ideas">
            {turn.suggestions.map((idea, i) => <li key={i}>
              <div>
                <strong>{idea.title}</strong>
                {index === turns.length - 1 && !turn.outcome && !sending && !blocked && !message.trim() &&
                  <button type="button" aria-label={`Use suggestion ${i + 1} in reply`} title="Use in reply"
                    onClick={() => selectSuggestion(i + 1)}>Use<ArrowUpRight /></button>}
              </div>
              <p>{idea.detail}</p>
            </li>)}
          </ol>}
        </div>
        {turn.outcome && <small className="map-chat-outcome">{turn.outcome}</small>}
      </article>)}
      {sending ? <article className="map-chat-turn">
        <UserMessage message={message} question={question} filenames={files.map((file) => file.name)} />
        <div className="map-chat-thinking"><LoaderCircle className="map-spinner" />Working on your map…</div>
      </article> : <>
        {(proposal || chat.discovery) && <MapDiscoveryReview current={current} proposed={proposal} offered={chat.offered}
          sources={sources} discovery={chat.discovery} disabled={blocked}
          onChange={(stepId, sourceIds) => { chat.setStepResources(stepId, sourceIds); onPreviewEdit(); }} />}
        {proposal && chat.hasChanges && <ProcessMapProposal key={turns.length} current={current} proposed={proposal} sources={sources} />}
        {questions.length > 0 && <section className="map-chat-questions" aria-label="Open questions">
          <h3>Open questions <span>{questions.length}</span></h3>
          {questions.map((item, index) => <button type="button" key={index} aria-label={`Reply to ${item}`}
            aria-pressed={question === item} disabled={blocked} onClick={() => quote(item)}>
            <span>{index + 1}</span>{item}<Reply />
          </button>)}
        </section>}
      </>}
    </div>
    <div className="map-chat-bottom">
      {stale ? <p role="alert">This draft changed. Dismiss the proposal and save your edits to continue.</p> :
        blocked && <p role="status">Save the draft to chat about your latest edits.</p>}
      {error && <p role="alert">{error}</p>}
      {proposal && <div className="map-chat-scope">
        <span role="status">{chat.hasChanges ? "Preview only" : "No changes selected"}</span>
        <button type="button" disabled={sending} onClick={onDismiss}>Dismiss proposal</button>
      </div>}
      <form className="map-chat-composer" onSubmit={(event) => { event.preventDefault(); void chat.send(); }}>
        {!sending && question && <div className="map-chat-quote">
          <Reply /><span>{question}</span>
          <button type="button" className="map-icon" aria-label="Cancel reply" onClick={() => quote()}><X /></button>
        </div>}
        {!sending && <MapAttachments files={files} pending={sending} onChange={chat.attach} />}
        <textarea rows={2} ref={composer} maxLength={6000} aria-label="Message about this map"
          placeholder={sending ? "Waiting for reply…" : question ? "Type your answer…" :
            proposal ? "Ask a question or suggest a change…" : hasSteps ? "Ask about this process…" : "Describe your process…"}
          value={sending ? "" : message} disabled={sending} onChange={(event) => chat.setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && question) { event.preventDefault(); quote(); }
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault(); event.currentTarget.form?.requestSubmit();
            }
          }} />
        <div className="map-chat-tools">
          <input hidden type="file" multiple accept={chatFileExtensions.join(",")} ref={upload} aria-label="Upload map chat files"
            onChange={(event) => {
              if (event.target.files?.length) chat.attach([...files, ...Array.from(event.target.files)]);
              event.target.value = "";
            }} />
          <button type="button" className="map-icon" aria-label="Attach files" title="Attach files" disabled={sending}
            onClick={() => upload.current?.click()}><Paperclip /></button>
          <small>{files.length && !sending ? "File text goes to AI with this message." : "AI uses this map, resources, approved maps and permitted activity summaries."}</small>
          {sending ? <button type="button" className="map-round map-chat-send" onClick={chat.stop}
            title="Stop response" aria-label="Stop response"><Square /></button> :
            <button type="submit" className="map-round map-chat-send" disabled={blocked || !message.trim()} title="Send message (Enter)"
              aria-label="Send map message">{question ? <CornerDownLeft /> : <ArrowUp />}</button>}
        </div>
      </form>
    </div>
  </section>;
}
