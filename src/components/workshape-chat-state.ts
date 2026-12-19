import type { ReportAnswer, ReportReply } from "./report-chat";
import { reportDefinition } from "@/lib/report-fields";
import type { WorkspaceLink } from "@/lib/workspace-lookup";
import { z } from "zod";
import { chatContextSchema, emptyChatContext, type ChatContext } from "@/lib/chat-context";
import type { DepartmentRenameDraft } from "@/lib/department-navigation";
import type { ChatClarification } from "@/lib/ai-chat";
import type { ChatChecks } from "@/lib/ai-activity-types";
import type { AppLinkScore } from "@/lib/ai-chat-scoring";
import { interruptedChatError, type ChatFailure } from "@/lib/chat-error";

const replaySchema=z.object({
  definition:reportDefinition.optional(),
  report:z.object({id:z.uuid(),version:z.number().int().positive()}).optional(),
});

export type ChatMessage = {
  reportTurn?:boolean;
  reportReplay?:z.infer<typeof replaySchema>;
  // Live report evidence belongs to this tab only. Never serialize it or send it to general chat.
  reportReply?:ReportReply;
  reportingDraft?: import("@/lib/organisation").ReportingDraft;
  titleDraft?: import("@/lib/organisation").TitleDraft;
  conversationContext?: ChatContext;
  failed?: boolean;
  role: "user" | "assistant";
  content: string;
  workspaceHandoff?: boolean;
  namedAppLinkCorrected?: true;
  promptPilot?: true;
  attachments?: string[];
  turnId?: string;
  clarification?: ChatClarification;
  replyTraceId?: string;
  checks?: ChatChecks;
  assessment?: AppLinkScore | "pending";
  table?: ChatTable;
  links?: { id: string; name: string }[];
  createProcessDescription?: string;
  createMap?: { domainId: string; description: string; mapId?: string };
  openLandscape?: boolean;
  openAgentBuilderDomainId?: string;
  openTemplateSetupDomainId?: string;
  departmentRename?: DepartmentRenameDraft;
  destinations?: WorkspaceLink[];
  showWorkQueue?: boolean;
};

export type ChatTable = { model: string; title: string };

export type SavedConversation = { id: string; title: string; updatedAt: string; messages: ChatMessage[]; draft: string; context: ChatContext; table: ChatTable | null };

type SavedChat = { historySignature?: string; conversationId?: string; title?: string; context?: ChatContext; open?: boolean; messages?: Array<ChatMessage & { traceId?: string }>; sent?: unknown; draft?: string; completedTurns?: number;
  table?: ChatTable | null; questionTurnId?: string | null; assessReplies?: boolean };
type ChatState = {
  conversationId: string;
  previousConversationId: string | null;
  title: string;
  context: ChatContext;
  conversations: SavedConversation[];
  storageError: string;
  open: boolean;
  messages: ChatMessage[];
  draft: string;
  draftInFlight: boolean;
  sent: (ChatMessage & { analysisContext?:import("@/lib/assistant-analysis").AnalysisContext; choiceFor?: string; files: readonly File[] }) | null;
  files: readonly File[];
  table: ChatTable | null;
  completedTurns: number;
  questionTurnId: string | null;
  assessReplies: boolean;
  pending: boolean;
  error: ChatFailure | null;
};

export const noChatFiles: readonly File[] = [];
const emptyChat: ChatState = { conversationId: "", previousConversationId: null, title: "New conversation", context: emptyChatContext, conversations: [], storageError: "", open: false, messages: [], draft: "", draftInFlight: false, sent: null, files: noChatFiles, table: null, completedTurns: 0,
  questionTurnId: null, assessReplies: false, pending: false, error: null };

export function finishChatDraft({ draft, draftInFlight }: Pick<ChatState, "draft" | "draftInFlight">, succeeded: boolean) {
  return { draft: succeeded && draftInFlight ? "" : draft, draftInFlight: false };
}

function restoreChat(key: string, legacyKey: string, storage: StorageLike): { state: ChatState; historySignature?: string } {
  try {
    const saved = JSON.parse(storage.getItem(key) ?? "null") as SavedChat | null;
    // Keep drafts from the old catalog assistant without restoring its canned replies.
    const preferences = saved ?? (JSON.parse(storage.getItem(legacyKey) ?? "null") as Pick<SavedChat, "open" | "draft"> | null);
    const messages = Array.isArray(saved?.messages) ? saved.messages.flatMap((message) => {
      const parsed = messageSchema.safeParse(message);
      return parsed.success ? [parsed.data as ChatMessage] : [];
    }) : [];
    const completedTurns = saved?.completedTurns;
    return { historySignature: typeof saved?.historySignature === "string" ? saved.historySignature : undefined, state: {
      ...emptyChat,
      conversationId: z.uuid().safeParse(saved?.conversationId).success ? saved!.conversationId! : "",
      title: typeof saved?.title === "string" ? saved.title.slice(0, 80) : "New conversation",
      context: chatContextSchema.safeParse(saved?.context).success ? saved!.context! : emptyChatContext,
      open: preferences?.open === true,
      draft: typeof preferences?.draft === "string" ? preferences.draft : "",
      table: typeof saved?.table?.model === "string" && typeof saved.table.title === "string" ? saved.table : null,
      assessReplies: saved?.assessReplies === true,
      questionTurnId: !saved?.table && typeof saved?.questionTurnId === "string" && messages.at(-1)?.role === "assistant" &&
        messages.at(-1)?.turnId === saved.questionTurnId && messages.at(-1)?.clarification ? saved.questionTurnId : null,
      completedTurns: typeof completedTurns === "number" && Number.isSafeInteger(completedTurns) && completedTurns >= 0 ?
        completedTurns : messages.filter(({ role }) => role === "user").length,
      ...recoverUnanswered(messages, saved?.sent),
    } };
  } catch {
    return { state: emptyChat };
  }
}

function storedMessage(message:ChatMessage):ChatMessage {
  if (message.titleDraft || message.reportingDraft) {
    const {titleDraft, reportingDraft, ...safe} = message;
    if (reportingDraft) return {...safe, content: "The reporting preview expired. Ask again to review the current reporting line."};
    return {...safe, content: "The job title preview expired. Ask again to review current employees."};
  }
  if (!message.reportReply) return message;
  const {reportReply,...safe}=message;
  return safe;
}

const messageSchema = z.object({
  reportTurn:z.boolean().optional(), reportReplay:replaySchema.optional(),
  failed: z.boolean().optional(), role: z.enum(["user", "assistant"]), content: z.string().max(1200), turnId: z.string().optional(),
  attachments: z.array(z.string().max(1000)).max(3).optional(),
  conversationContext: chatContextSchema.optional(), table: z.object({ model: z.string(), title: z.string() }).optional(),
  links: z.array(z.object({ id: z.uuid(), name: z.string() })).max(3).optional(),
  destinations: z.array(z.object({ name: z.string(), department: z.string().optional(),
    href: z.string().regex(/^\/[a-z][^\s\\]*$/) })).max(5).optional(),
  showWorkQueue: z.boolean().optional(), openLandscape: z.boolean().optional(),
  openAgentBuilderDomainId: z.uuid().optional(), openTemplateSetupDomainId: z.uuid().optional(),
  departmentRename: z.object({ domainId: z.uuid(), currentName: z.string(), name: z.string() }).optional(),
  createMap: z.object({ domainId: z.uuid(), description: z.string(), mapId: z.uuid().optional() }).optional(), createProcessDescription: z.string().optional(),
  clarification: z.object({ reason: z.enum(["department", "managed_department", "app", "scope"]), choices: z.array(z.string()).max(3) }).optional(),
  replyTraceId: z.uuid().optional(), workspaceHandoff: z.boolean().optional(), namedAppLinkCorrected: z.literal(true).optional(),
  checks: z.object({ reply: z.enum(["passed", "failed", "skipped"]), appLinks: z.enum(["passed", "failed", "skipped"]), workspaceActions: z.enum(["passed", "failed", "skipped"]) }).optional(),
});
const conversationSchema = z.object({ id: z.uuid(), title: z.string().max(80), updatedAt: z.string(),
  messages: z.array(messageSchema), draft: z.string().max(1000), context: chatContextSchema,
  table: z.object({ model: z.string(), title: z.string() }).nullable() });

function recoverUnanswered(messages: ChatMessage[], candidate?: unknown): Pick<ChatState, "messages" | "sent" | "error"> & Partial<Pick<ChatState, "questionTurnId">> {
  const last = messages.at(-1);
  const parsed = messageSchema.extend({ choiceFor: z.string().optional() }).safeParse(candidate ?? (last?.failed ? last : null));
  if (!parsed.success || parsed.data.role !== "user") return { messages, sent: null, error: null };
  const previous = candidate ? messages : messages.slice(0, -1);
  const clarification = previous.at(-1);
  return { messages: previous, sent: { ...parsed.data, failed: undefined, files: noChatFiles,
    choiceFor: clarification?.clarification?.choices.includes(parsed.data.content) ? clarification.turnId : undefined },
    questionTurnId: clarification?.clarification ? clarification.turnId ?? null : null,
    error: interruptedChatError(Boolean(parsed.data.attachments?.length)) };
}

function failedMessage(sent: NonNullable<ChatState["sent"]>): ChatMessage {
  return { role: sent.role, content: sent.content, reportTurn:sent.reportTurn, attachments: sent.attachments, turnId: sent.turnId, table: sent.table, failed: true };
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;
export function createChatStore(actorId?: string, storage?: { session: StorageLike; history: StorageLike }) {
  const legacyKey = actorId && `workshape-ai-sidebar:${actorId}`;
  const key = legacyKey && `${legacyKey}:v2`;
  const historyKey = actorId && `workshape-chat-history:${actorId}:v1`;
  let session = storage?.session;
  let history = storage?.history;
  try {
    if (typeof window !== "undefined") { session ??= sessionStorage; history ??= localStorage; }
  } catch { /* Storage can be unavailable in private or managed browsers. */ }
  const recovered = key && legacyKey && session ? restoreChat(key, legacyKey, session) : undefined;
  let state = recovered?.state ?? emptyChat;
  const listeners = new Set<() => void>();
  // Files and report snapshots stay in tab memory and match only the version we left.
  const transient = new Map<string, { signature: string; reports: Map<string,ReportAnswer>; files: readonly File[]; sent: ChatState["sent"]; error: ChatState["error"] }>();
  function readHistory(): SavedConversation[] {
    if (!history || !historyKey) return [];
    try {
      const values: unknown = JSON.parse(history.getItem(historyKey) ?? "[]");
      return Array.isArray(values) ? values.flatMap((value) => {
        const parsed = conversationSchema.safeParse(value);
        return parsed.success ? [parsed.data as SavedConversation] : [];
      }) : [];
    } catch { return []; }
  }
  if (actorId) state = { ...state, conversationId: state.conversationId || crypto.randomUUID(), conversations: readHistory() };
  function library() {
    const byId = new Map<string, SavedConversation>();
    const sources = state.storageError ? [...readHistory(), ...state.conversations] : [...state.conversations, ...readHistory()];
    for (const item of sources) byId.set(item.id, item);
    return [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  function emit() { for (const listener of listeners) listener(); }
  function signature(value: Pick<SavedConversation, "title" | "messages" | "draft" | "context" | "table">) {
    return JSON.stringify({ title: value.title, messages: value.messages.map((message) => messageSchema.parse(message)), draft: value.draft, context: value.context, table: value.table });
  }
  const restored = readHistory().find((item) => item.id === state.conversationId);
  if (restored && state.title === "New conversation" && state.messages.length) state = { ...state, title: restored.title };
  let lastSaved = recovered?.historySignature ?? (restored ? signature({ ...state, messages: state.sent ? [...state.messages, failedMessage(state.sent)] : state.messages,
    title: state.title === "New conversation" ? restored.title : state.title }) : "");
  function update(patch: Partial<ChatState>) {
    state = { ...state, ...patch };
    if (key) {
      if (!state.pending && (state.messages.length || state.draft.trim() || state.sent || state.files.length)) {
        const failed = state.sent ? failedMessage(state.sent) : null;
        let record: SavedConversation = { id: state.conversationId, title: state.title === "New conversation" ?
          (state.messages.find((message) => message.role === "user")?.content || state.sent?.content || state.draft || `File draft: ${state.files[0].name}`).slice(0, 70) : state.title,
          updatedAt: new Date().toISOString(), messages: (failed && state.error ? [...state.messages, failed] : state.messages).map(storedMessage),
          draft: state.draft, context: state.context, table: state.table };
        if (signature(record) !== lastSaved || state.storageError) {
          const onDisk = readHistory().find(({ id }) => id === record.id);
          if (lastSaved && onDisk && signature(onDisk) !== lastSaved) {
            // Another tab changed this conversation. Preserve both versions.
            record = { ...record, id: crypto.randomUUID(), title: `${record.title.slice(0, 65)} (copy)` };
          }
          const conversations = [record, ...library().filter(({ id }) => id !== record.id)];
          const active = { conversationId: record.id, title: state.messages.length || state.sent ? record.title : state.title, conversations };
          try {
            if (!history) throw new Error("Storage unavailable");
            history.setItem(historyKey!, JSON.stringify(conversations));
            lastSaved = signature(record);
            state = { ...state, ...active, storageError: "" };
          } catch { state = { ...state, ...active, storageError: "Conversation history could not be saved on this browser. Your current chat is still available in this tab." }; }
        }
      }
      const { open, messages, draft, completedTurns, table, questionTurnId, assessReplies, conversationId, title, context } = state;
      const unanswered = state.sent ? { ...failedMessage(state.sent), choiceFor: state.sent.choiceFor } : null;
      try { session?.setItem(key, JSON.stringify({ open, messages:messages.map(storedMessage), sent: unanswered, draft, completedTurns, table, questionTurnId, assessReplies, conversationId, title, context, historySignature: lastSaved })); }
      catch { /* The active conversation remains in memory. */ }
    }
    emit();
  }
  function reset(record?: SavedConversation) {
    const previous = library().find(({ id }) => id === state.conversationId);
    if (previous) {
      const reports=new Map<string,ReportAnswer>();
      for (const message of state.messages) {
        if (message.turnId && message.reportReply?.answer) reports.set(message.turnId,message.reportReply.answer);
      }
      transient.set(previous.id, { signature: signature(previous),reports,files:state.files,sent:state.sent,error:state.error });
    }
    const cached = record && transient.get(record.id);
    const retained = cached && cached.signature === signature(record!) ? cached : undefined;
    if (record) transient.delete(record.id);
    state = { ...emptyChat, open: state.open, assessReplies: state.assessReplies, conversations: library(), storageError: state.storageError,
      previousConversationId: previous?.id ?? null, conversationId: crypto.randomUUID(), ...(record ? { conversationId: record.id, title: record.title,
        draft: record.draft, context: record.context, table: record.table,
        completedTurns: record.messages.filter(({ role, failed }) => role === "user" && !failed).length,
        ...recoverUnanswered(record.messages), ...(retained ? { files: retained.files,
          ...(retained.sent ? { sent: retained.sent, error: retained.error } : {}) } : {}) } : {}) };
    lastSaved = record && readHistory().some(({ id }) => id === record.id) ? signature(record) : "";
    update({});
    return retained?.reports;
  }
  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    update,
    refreshHistory() { state = { ...state, conversations: library() }; emit(); },
    newConversation() { if (state.pending) return false; update({}); reset(); return true; },
    openConversation(id: string, recheck?:(snapshot:ReportAnswer)=>Promise<ReportReply|undefined>) {
      if (state.pending) return false;
      if (id === state.conversationId) return true;
      update({});
      const record = library().find((item) => item.id === id);
      if (!record) return false;
      const reports=reset(record);
      if (recheck && reports?.size) {
        for (const message of state.messages) {
          const snapshot=message.role==="assistant" && message.turnId && reports.get(message.turnId);
          if (!snapshot) continue;
          // A later navigation or a manual refresh supersedes the pending read.
          void recheck(snapshot).then(reportReply=>{
            if (reportReply && state.conversationId===id && state.messages.includes(message))
              update({messages:state.messages.map(item=>item===message ? {...item,reportReply} : item)});
          });
        }
      }
      return true;
    },
    renameConversation(title: string) { if (title.trim()) update({ title: title.trim().slice(0, 80) }); },
    editMessage(index: number) {
      const message = index === state.messages.length && state.error ? state.sent : state.messages[index];
      if (state.pending || message?.role !== "user") return false;
      update({});
      const prefix = state.messages.slice(0, index);
      const record: SavedConversation = { id: crypto.randomUUID(), title: `${state.title.slice(0, 65)} (edited)`,
        updatedAt: new Date().toISOString(), messages: prefix, draft: message.content,
        context: [...prefix].reverse().find((item) => item.role === "assistant" && item.conversationContext)?.conversationContext ?? emptyChatContext,
        table: message.table ?? null };
      reset(record); return true;
    },
  };
}

const serverStore = createChatStore();
// The sidebar can remount on a route change while a chat request is still in flight.
const browserStores = new Map<string, ReturnType<typeof createChatStore>>();

export function getWorkspaceChat(actorId: string) {
  if (typeof window === "undefined") return serverStore;
  const existing = browserStores.get(actorId);
  if (existing) return existing;
  const chat = createChatStore(actorId);
  browserStores.set(actorId, chat);
  return chat;
}

export const getServerChatSnapshot = () => emptyChat;
