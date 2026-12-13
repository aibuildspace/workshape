"use client";
import type { ChatContext } from "@/lib/chat-context";

export function ChatContextPanel({ context, onChange, disabled }: { context: ChatContext; onChange: (value: ChatContext) => void; disabled: boolean }) {
  if (!Object.values(context).some(Boolean)) return null;
  return <details className="chat-context-panel" onKeyDown={(event) => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.preventDefault(); event.stopPropagation(); event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary><span>Working on</span><strong>{context.change || context.task}</strong>{(context.employee || context.department) && <small>{[context.employee, context.department].filter(Boolean).join(" · ")}</small>}<span className="chat-context-edit" aria-hidden="true">Edit</span></summary>
    <div className="chat-context-fields">
      <p>Conversation notes help carry details into follow-ups. Correct them here as needed.</p>
      {([['task', 'Task', 1000], ['employee', 'Employee', 100], ['department', 'Department', 100], ['change', 'Requested change', 500]] as const).map(([key, label, maxLength]) =>
        <label key={key}>{label}<input value={context[key]} maxLength={maxLength} disabled={disabled}
          onChange={(event) => onChange({ ...context, [key]: event.target.value })} /></label>)}
    </div>
  </details>;
}
