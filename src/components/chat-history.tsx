"use client";
import { useEffect, useRef, useState } from "react";
import type { SavedConversation } from "./workshape-chat-state";
import { chatSearchParts, chatSearchPreview, chatTextMatches } from "@/lib/chat-search";

export function ChatHistory({ conversations, currentId, title, onRename, onOpen }: {
  conversations: SavedConversation[]; currentId: string; title: string; onRename: (title: string) => void; onOpen: (id: string, query?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Browsing history on a phone should not immediately raise the software keyboard.
    if (window.matchMedia("(pointer: fine)").matches) search.current?.focus({ preventScroll: true });
  }, []);
  const term = query.trim();
  const matching = conversations.filter((item) => [item.title, item.draft, ...Object.values(item.context), ...item.messages.map(({ content }) => content)]
    .some((value) => !term || chatTextMatches(value, term)));
  return <section className="chat-history-panel" aria-label="Conversation history">
    <p>Saved for your account on this browser. Queued files stay available in this tab; attach them again after reloading.</p>
    <form className="chat-history-rename" onSubmit={(event) => {
      event.preventDefault(); const data = new FormData(event.currentTarget); onRename(String(data.get("title") ?? ""));
    }}><label>Conversation name<input key={currentId + title} name="title" defaultValue={title} maxLength={80} required /></label><button type="submit" className="trace-control">Rename</button></form>
    <label className="chat-history-search">Find a conversation<input ref={search} type="search" value={query} maxLength={200}
      placeholder="Search names, messages, or people" onChange={(event) => setQuery(event.target.value)} /></label>
    <p className="chat-history-results" role="status">{term ? `${matching.length} ${matching.length === 1 ? "conversation" : "conversations"} found` : "Recent conversations"}</p>
    <ul>{matching.map((item) => {
      const matchedMessage = term && item.messages.find(({ content }) => chatTextMatches(content, term));
      const preview = matchedMessage ? chatSearchPreview(matchedMessage.content, term) : item.draft || item.messages.at(-1)?.content;
      const count = item.messages.length;
      return <li key={item.id}>
        <button type="button" aria-current={item.id === currentId ? "true" : undefined} onClick={() => onOpen(item.id, matchedMessage ? term : undefined)}>
          <span className="chat-history-row-title"><strong>{item.title}</strong>{item.id === currentId && <span className="chat-history-badge">Current</span>}</span>
          {preview && <span className="chat-history-preview">{chatSearchParts(preview, term).map((part, index) => part.match ? <mark key={index}>{part.text}</mark> : part.text)}</span>}
          <small>{item.draft.trim() ? <span className="chat-history-draft">Unsent draft · </span> : item.messages.at(-1)?.failed ? "Reply failed · " : ""}
            {count} {count === 1 ? "message" : "messages"} · <time dateTime={item.updatedAt}>{new Date(item.updatedAt).toLocaleString(undefined,
              { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</time></small>
        </button>
      </li>;
    })}</ul>
    {conversations.length > 0 && !matching.length && <p>No conversations match your search.</p>}
    {!conversations.length && <p>Your conversations will appear here after you start chatting.</p>}
  </section>;
}
