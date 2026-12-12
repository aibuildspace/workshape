import type { DepartmentRenameDraft } from "@/lib/department-navigation";
import type { ChatClarification } from "@/lib/ai-chat";
import type { ChatChecks } from "@/lib/ai-activity-types";
import type { AppLinkScore } from "@/lib/ai-chat-scoring";

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  workspaceHandoff?: boolean;
  namedAppLinkCorrected?: true;
  promptPilot?: true;
  turnId?: string;
  clarification?: ChatClarification;
  replyTraceId?: string;
  checks?: ChatChecks;
  assessment?: AppLinkScore | "pending";
  table?: ChatTable;
  links?: { id: string; name: string }[];
  createProcessDescription?: string;
  createMap?: { domainId: string; description: string };
  openLandscape?: boolean;
  openAgentBuilderDomainId?: string;
  openTemplateSetupDomainId?: string;
  departmentRename?: DepartmentRenameDraft;
  showWorkQueue?: boolean;
};

export type ChatTable = { model: string; title: string };

type SavedChat = { open?: boolean; messages?: Array<ChatMessage & { traceId?: string }>; draft?: string; completedTurns?: number;
  table?: ChatTable | null; questionTurnId?: string | null; assessReplies?: boolean };
type ChatState = {
  open: boolean;
  messages: ChatMessage[];
  draft: string;
  sent: (ChatMessage & { choiceFor?: string }) | null;
  table: ChatTable | null;
  completedTurns: number;
  questionTurnId: string | null;
  assessReplies: boolean;
  pending: boolean;
  error: { message: string; provider: boolean; retryable: boolean } | null;
};

const emptyChat: ChatState = { open: false, messages: [], draft: "", sent: null, table: null, completedTurns: 0,
  questionTurnId: null, assessReplies: false, pending: false, error: null };

function restoreChat(key: string, legacyKey: string): ChatState {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as SavedChat | null;
    // Keep drafts from the old catalog assistant without restoring its canned replies.
    const preferences = saved ?? (JSON.parse(sessionStorage.getItem(legacyKey) ?? "null") as Pick<SavedChat, "open" | "draft"> | null);
    const messages = Array.isArray(saved?.messages) ? saved.messages.slice(-20).map(({ traceId: _traceId, assessment, ...message }) =>
      ({ ...message, assessment: assessment === "pending" ? undefined : assessment })) : [];
    const completedTurns = saved?.completedTurns;
    return {
      ...emptyChat,
      open: preferences?.open === true,
      draft: typeof preferences?.draft === "string" ? preferences.draft : "",
      messages,
      table: typeof saved?.table?.model === "string" && typeof saved.table.title === "string" ? saved.table : null,
      assessReplies: saved?.assessReplies === true,
      questionTurnId: !saved?.table && typeof saved?.questionTurnId === "string" && messages.at(-1)?.role === "assistant" &&
        messages.at(-1)?.turnId === saved.questionTurnId && messages.at(-1)?.clarification ? saved.questionTurnId : null,
      completedTurns: typeof completedTurns === "number" && Number.isSafeInteger(completedTurns) && completedTurns >= 0 ?
        completedTurns : messages.filter(({ role }) => role === "user").length,
    };
  } catch {
    return emptyChat;
  }
}

function createChatStore(actorId?: string) {
  const legacyKey = actorId && `workshape-ai-sidebar:${actorId}`;
  const key = legacyKey && `${legacyKey}:v2`;
  let state = key && legacyKey ? restoreChat(key, legacyKey) : emptyChat;
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    update(patch: Partial<ChatState>) {
      state = { ...state, ...patch };
      if (key) {
        const { open, messages, draft, completedTurns, table, questionTurnId, assessReplies } = state;
        try { sessionStorage.setItem(key, JSON.stringify({ open, messages: messages.slice(-20), draft, completedTurns, table, questionTurnId, assessReplies })); }
        catch { /* The conversation remains available in this tab. */ }
      }
      for (const listener of listeners) listener();
    },
  };
}

const serverStore = createChatStore();
// The sidebar can remount on a route change while a chat request is still in flight.
const browserStores = new Map<string, ReturnType<typeof createChatStore>>();

export function getWorkshapeChat(actorId: string) {
  if (typeof window === "undefined") return serverStore;
  const existing = browserStores.get(actorId);
  if (existing) return existing;
  const chat = createChatStore(actorId);
  browserStores.set(actorId, chat);
  return chat;
}

export const getServerChatSnapshot = () => emptyChat;
