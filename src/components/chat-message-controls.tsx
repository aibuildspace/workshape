"use client";
import { Copy, Pencil } from "lucide-react";
import { useState } from "react";

export function ChatMessageControls({ content, onEdit, disabled, user = false }: { content: string; onEdit?: () => void; disabled?: boolean; user?: boolean }) {
  const [notice, setNotice] = useState("");
  const label = user ? "Copy message" : "Copy reply";
  return <div className="chat-message-controls">
    <button type="button" className="ai-chat-reply-button" aria-label={label} title={label} onClick={async () => {
      try { await navigator.clipboard.writeText(content); setNotice("Copied"); }
      catch { setNotice("Copy unavailable. Select the message text to copy it."); }
    }}><Copy size={15} aria-hidden="true" /></button>
    {onEdit && <button type="button" className="ai-chat-reply-button" aria-label="Edit &amp; resend" title="Edit &amp; resend" disabled={disabled} onClick={onEdit}><Pencil size={15} aria-hidden="true" /></button>}
    <span role="status">{notice}</span>
  </div>;
}
