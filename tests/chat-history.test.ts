import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatStore } from "../src/components/workshape-chat-state";

function storage() {
  const values = new Map<string, string>();
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}

test("named chat history survives a new tab, isolates accounts, and preserves branches", () => {
  const history = storage();
  const session = storage();
  const chat = createChatStore("alice", { session, history });
  const originalId = chat.getSnapshot().conversationId;
  chat.update({ messages: [{ role: "user", content: "Change the fictional HR reviewer's manager" },
    { role: "assistant", content: "Review the employee list." }, { role: "user", content: "Request approval for that" },
    { role: "assistant", content: "No matching published form is available." }], draft: "Unsent follow-up" });
  chat.renameConversation("Fictional reporting change");
  assert.equal(chat.getSnapshot().conversations[0].title, "Fictional reporting change");
  assert.equal(chat.editMessage(0), true);
  assert.notEqual(chat.getSnapshot().conversationId, originalId);
  assert.equal(chat.getSnapshot().messages.length, 0);
  assert.equal(chat.getSnapshot().draft, "Change the fictional HR reviewer's manager");
  assert.equal(chat.openConversation(originalId), true);
  assert.equal(chat.getSnapshot().messages.length, 4);
  assert.equal(chat.getSnapshot().draft, "Unsent follow-up");
  const anotherTab = createChatStore("alice", { session: storage(), history });
  assert.ok(anotherTab.getSnapshot().conversations.some(({ id }) => id === originalId));
  assert.equal(anotherTab.openConversation(originalId), true);
  assert.equal(anotherTab.getSnapshot().messages.length, 4);
  const otherAccount = createChatStore("bob", { session: storage(), history });
  assert.deepEqual(otherAccount.getSnapshot().conversations, []);
  assert.equal(otherAccount.openConversation(originalId), false);
  const reloaded = createChatStore("alice", { session, history });
  assert.equal(reloaded.getSnapshot().conversationId, originalId);
  assert.equal(reloaded.getSnapshot().draft, "Unsent follow-up");
});

test("pending replies cannot switch conversations or edit earlier messages", () => {
  const chat = createChatStore("alice", { session: storage(), history: storage() });
  chat.update({ messages: [{ role: "user", content: "A request" }], pending: true });
  const id = chat.getSnapshot().conversationId;
  assert.equal(chat.newConversation(), false);
  assert.equal(chat.openConversation(id), false);
  assert.equal(chat.editMessage(0), false);
  assert.equal(chat.getSnapshot().conversationId, id);
});

test("storage failures keep in-memory history and attachments are never stored", () => {
  const history = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  const chat = createChatStore("alice", { session: storage(), history });
  chat.update({ draft: "Keep this draft", files: [new File(["fictional file content"], "example.txt")] });
  const id = chat.getSnapshot().conversationId;
  assert.match(chat.getSnapshot().storageError, /could not be saved/);
  assert.equal(chat.newConversation(), true);
  assert.equal(chat.openConversation(id), true);
  assert.equal(chat.getSnapshot().draft, "Keep this draft");
  assert.equal(chat.getSnapshot().files.length, 1);
  const workingHistory = storage();
  const working = createChatStore("alice", { session: storage(), history: workingHistory });
  working.update({ draft: "Read the attachment", files: [new File(["fictional file content"], "example.txt")] });
  assert.ok(!JSON.stringify([...workingHistory.values.values()]).includes("fictional file content"));
});

test("New chat clears task state immediately, saves the previous draft, and stays fresh after reload", () => {
  const session = storage(), history = storage();
  const chat = createChatStore("alice", { session, history });
  chat.update({ messages: [{ role: "user", content: "Fictional old task" }, { role: "assistant", content: "Previous answer" }],
    draft: "Keep this follow-up", context: { task: "Old task", employee: "Example person", department: "Example team", change: "Review" },
    table: { model: "example", title: "Example table" }, completedTurns: 1 });
  const previous = chat.getSnapshot().conversationId;
  assert.equal(chat.newConversation(), true);
  const fresh = chat.getSnapshot();
  assert.notEqual(fresh.conversationId, previous);
  assert.equal(fresh.previousConversationId, previous);
  assert.deepEqual(fresh.messages, []);
  assert.equal(fresh.draft, "");
  assert.equal(fresh.title, "New conversation");
  assert.equal(fresh.context.task, "");
  assert.equal(fresh.context.employee, "");
  assert.equal(fresh.table, null);
  assert.equal(fresh.sent, null);
  assert.equal(fresh.error, null);
  assert.equal(fresh.completedTurns, 0);
  const reloaded = createChatStore("alice", { session, history });
  assert.equal(reloaded.getSnapshot().conversationId, fresh.conversationId);
  assert.deepEqual(reloaded.getSnapshot().messages, []);
  assert.equal(reloaded.getSnapshot().draft, "");
  assert.equal(chat.openConversation(previous), true);
  assert.equal(chat.getSnapshot().draft, "Keep this follow-up");
  assert.equal(chat.getSnapshot().context.task, "Old task");
});

test("switching conversations retains queued files in this tab without persisting their contents", () => {
  const session = storage(), history = storage();
  const chat = createChatStore("alice", { session, history });
  const fixture = new File(["fictional private fixture text"], "example.txt");
  chat.update({ files: [fixture] });
  const previous = chat.getSnapshot().conversationId;
  chat.newConversation();
  assert.deepEqual(chat.getSnapshot().files, []);
  assert.ok(chat.getSnapshot().conversations.some(({ id }) => id === previous));
  chat.openConversation(previous);
  assert.equal(chat.getSnapshot().files[0], fixture);
  // Opening the active row does not reset an attachment draft.
  chat.openConversation(previous);
  assert.equal(chat.getSnapshot().files[0], fixture);
  const reloaded = createChatStore("alice", { session, history });
  assert.equal(reloaded.getSnapshot().files.length, 0);
  assert.ok(!JSON.stringify([...session.values, ...history.values]).includes("fictional private fixture text"));
});

test("files cached in a tab are not restored onto a conversation revised in another tab", () => {
  const session = storage(), history = storage();
  const first = createChatStore("alice", { session, history });
  first.update({ draft: "Original attachment draft", files: [new File(["original"], "example.txt")] });
  const previous = first.getSnapshot().conversationId;
  first.newConversation();
  const second = createChatStore("alice", { session: storage(), history });
  second.openConversation(previous);
  second.update({ draft: "Revised elsewhere" });
  first.openConversation(previous);
  assert.equal(first.getSnapshot().draft, "Revised elsewhere");
  assert.deepEqual(first.getSnapshot().files, []);
});

test("corrupt saved conversations are ignored without hiding valid history", () => {
  const history = storage();
  const chat = createChatStore("alice", { session: storage(), history });
  chat.update({ messages: [{ role: "user", content: "A valid question" }] });
  const key = "workshape-chat-history:alice:v1";
  const valid = JSON.parse(history.getItem(key)!);
  history.setItem(key, JSON.stringify([{ ...valid[0], id: "bad", messages: "invalid" }, ...valid]));
  const restored = createChatStore("alice", { session: storage(), history });
  assert.equal(restored.getSnapshot().conversations.length, 1);
});

test("concurrent browser tabs preserve both drafts instead of overwriting history", () => {
  const history = storage();
  const first = createChatStore("alice", { session: storage(), history });
  first.update({ messages: [{ role: "user", content: "Original question" }] });
  const originalId = first.getSnapshot().conversationId;
  const second = createChatStore("alice", { session: storage(), history });
  second.openConversation(originalId);
  first.update({ draft: "First tab's follow-up" });
  second.update({ draft: "Second tab's follow-up" });
  assert.notEqual(second.getSnapshot().conversationId, originalId);
  const third = createChatStore("alice", { session: storage(), history });
  assert.ok(third.getSnapshot().conversations.some(({ draft }) => draft === "First tab's follow-up"));
  assert.ok(third.getSnapshot().conversations.some(({ draft }) => draft === "Second tab's follow-up"));
});

test("inline report turns stay in the conversation without storing source choices or evidence",()=>{
  const session=storage(),history=storage();
  const chat=createChatStore("alice",{session,history});
  chat.update({messages:[
    {role:"user",reportTurn:true,content:"Show spending"},
    {role:"assistant",reportTurn:true,content:"Choose a report",reportReply:{
      content:"Which report?",choices:[{title:"Private source title",question:"Show one",query:{label:"Private department"}}]}},
  ]});
  for (const store of [session,history]) assert.doesNotMatch([...store.values.values()].join(""),/Private|reportReply/);
  const restored=createChatStore("alice",{session,history}).getSnapshot();
  assert.equal(restored.messages.length,2);
  assert.ok(restored.messages.every(m=>m.reportTurn));
  assert.equal(restored.messages[0].content,"Show spending");
});
