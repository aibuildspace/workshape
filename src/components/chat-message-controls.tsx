"use client";
import { useState } from "react";

export function ChatMessageControls({ content, onEdit, disabled, user = false }: { content: string; onEdit?: () => void; disabled?: boolean; user?: boolean }) {
  const [notice, setNotice] = useState("");
  return <div className="chat-message-controls">
    <button type="button" className="trace-control" aria-label={user ? "Copy message" : "Copy reply"} onClick={async () => {
      try { await navigator.clipboard.writeText(content); setNotice("Copied"); }
      catch { setNotice("Copy unavailable. Select the message text to copy it."); }
    }}>Copy</button>
    {onEdit && <button type="button" className="trace-control" disabled={disabled} onClick={onEdit}>Edit &amp; resend</button>}
    <span role="status">{notice}</span>
  </div>;
}
