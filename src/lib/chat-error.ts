export type ChatFailure = {
  title: string;
  message: string;
  provider: boolean;
  retryable: boolean;
  signIn?: boolean;
  needsFiles?: boolean;
};

export function chatResponseError(status: number, detail?: unknown): ChatFailure {
  const message = typeof detail === "string" && detail.trim() ? detail : undefined;
  if (status === 401) return { title: "Sign in to continue", message: "Your session has ended. Your conversation and draft are kept on this browser.",
    provider: false, retryable: false, signIn: true };
  if (status === 403 || status === 409) return { title: "Chat access changed", message: message ?? "Reload Workshape to check your account and chat access.",
    provider: false, retryable: false };
  if (status === 429) return { title: "Chat is busy", message: message ?? "Wait a moment, then retry this message.", provider: false, retryable: true };
  if (status === 408 || status === 504) return { title: "Reply timed out", message: message ?? "The reply took too long. You can retry this message.", provider: status >= 500, retryable: true };
  return { title: status >= 500 ? "AI response unavailable" : "Couldn’t get a reply",
    message: message ?? "Workshape couldn’t get a reply. Your message is kept below.", provider: status >= 500,
    retryable: status < 400 || status >= 500 };
}

export function interruptedChatError(needsFiles = false): ChatFailure {
  return { title: "Reply interrupted", message: needsFiles ?
    "Files aren’t stored in history. Attach the files again before retrying this message." :
    "The reply wasn’t completed. You can retry this message when you’re ready.", provider: false, retryable: true, needsFiles };
}
