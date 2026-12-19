import type { ChatChecks } from "./ai-activity-types";
import type { ResolvedChatReply } from "./ai-chat";
import type { AppLinkScore } from "./ai-chat-scoring";

export const chatEventsType = "application/x-ndjson";

export type ChatReplyPayload = ResolvedChatReply["response"] & { reportReply?: import("../components/report-chat").ReportReply; traceId: string | null; checks: ChatChecks; promptPilot?: true };
export type ChatReplyEvent =
  | { type: "review"; groups:number }
  | { type: "error"; status:number; error:string }
  | { type: "reply"; reply: ChatReplyPayload }
  | { type: "assessment"; assessment: AppLinkScore };

export async function readChatEvents(response: Response, onEvent: (event: ChatReplyEvent) => void) {
  if (!response.body) throw new Error("Chat response body missing");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (buffer + decoder.decode(value, { stream: true })).split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line) onEvent(JSON.parse(line) as ChatReplyEvent);
    }
    buffer += decoder.decode();
    if (buffer.trim()) onEvent(JSON.parse(buffer) as ChatReplyEvent);
  } finally {
    reader.releaseLock();
  }
}
