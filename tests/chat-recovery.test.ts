import assert from "node:assert/strict";
import { test } from "node:test";
import { createChatStore } from "../src/components/workshape-chat-state";
import { chatResponseError, interruptedChatError } from "../src/lib/chat-error";

function storage() {
  const values = new Map<string, string>();
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
}

test("reloading an interrupted reply restores its retry and a separate follow-up draft", () => {
  const session = storage(), history = storage();
  const chat = createChatStore("alice", { session, history });
  const turnId = crypto.randomUUID();
  // Typing saves a draft before sending starts. Recovery must use that saved baseline.
  chat.update({ draft: "First fictional question" });
  chat.update({ draft: "First fictional question", draftInFlight: true, pending: true,
    sent: { role: "user", content: "First fictional question", turnId, files: [] } });
  chat.update({ draft: "Keep this separate follow-up", draftInFlight: false });
  const restored = createChatStore("alice", { session, history });
  assert.equal(restored.getSnapshot().pending, false);
  assert.equal(restored.getSnapshot().draft, "Keep this separate follow-up");
  assert.equal(restored.getSnapshot().sent?.content, "First fictional question");
  assert.equal(restored.getSnapshot().sent?.turnId, turnId);
  assert.equal(restored.getSnapshot().messages.length, 0);
  assert.equal(restored.getSnapshot().error?.retryable, true);
  assert.equal(restored.getSnapshot().error?.needsFiles, false);
  restored.update({});
  assert.equal(restored.getSnapshot().conversationId, chat.getSnapshot().conversationId);
  assert.equal(restored.getSnapshot().conversations.length, 1);
  assert.equal(restored.getSnapshot().conversations[0].messages.length, 1);
  assert.equal(restored.getSnapshot().conversations[0].messages[0].failed, true);
});

test("failed conversations reopen with a retry without duplicating the failed turn or overwriting history", () => {
  const session = storage(), history = storage();
  const chat = createChatStore("alice", { session, history });
  chat.update({ messages: [{ role: "user", content: "Previous question" }, { role: "assistant", content: "Previous answer" }],
    sent: { role: "user", content: "Unanswered question", files: [], turnId: crypto.randomUUID() }, error: interruptedChatError(), draft: "Follow-up" });
  const id = chat.getSnapshot().conversationId;
  const reopened = createChatStore("alice", { session: storage(), history });
  assert.equal(reopened.openConversation(id), true);
  assert.equal(reopened.getSnapshot().messages.length, 2);
  assert.equal(reopened.getSnapshot().sent?.content, "Unanswered question");
  assert.equal(reopened.getSnapshot().completedTurns, 1);
  assert.equal(reopened.getSnapshot().draft, "Follow-up");
  reopened.update({ draft: "Revised follow-up" });
  assert.equal(reopened.getSnapshot().conversationId, id);
  assert.equal(reopened.getSnapshot().conversations.length, 1);
  const reloaded = createChatStore("alice", { session, history });
  reloaded.update({});
  assert.equal(reloaded.getSnapshot().conversations.length, 1);
  reloaded.update({ draft: "Earlier tab revised follow-up" });
  assert.equal(reloaded.getSnapshot().conversations.length, 2); // Earlier tab retains its own draft as a copy.
});

test("recovery keeps attachment names but requires reattachment and never persists file text", () => {
  const session = storage(), history = storage();
  const chat = createChatStore("alice", { session, history });
  chat.update({ sent: { role: "user", content: "Summarise this fictional fixture", attachments: ["fictional.txt"],
    files: [new File(["never persist these file contents"], "fictional.txt")] }, error: interruptedChatError() });
  const id = chat.getSnapshot().conversationId;
  for (const restored of [createChatStore("alice", { session, history }), createChatStore("alice", { session: storage(), history })]) {
    if (!restored.getSnapshot().sent) restored.openConversation(id);
    assert.equal(restored.getSnapshot().error?.needsFiles, true);
    assert.deepEqual(restored.getSnapshot().sent?.attachments, ["fictional.txt"]);
    assert.deepEqual(restored.getSnapshot().sent?.files, []);
    assert.deepEqual(restored.getSnapshot().files, []);
  }
  assert.ok(!JSON.stringify([...session.values, ...history.values]).includes("never persist these file contents"));
});

test("a failed clarification retains the original question and answer on reopen", () => {
  const session = storage(), history = storage();
  const chat = createChatStore("alice", { session, history });
  const turnId = crypto.randomUUID();
  chat.update({ messages: [{ role: "user", content: "Which team?" }, { role: "assistant", content: "Choose a team", turnId,
    clarification: { reason: "department", choices: ["Example team"] } }], questionTurnId: turnId,
    sent: { role: "user", content: "Example team", files: [], choiceFor: turnId }, error: interruptedChatError() });
  const id = chat.getSnapshot().conversationId;
  chat.newConversation();
  chat.openConversation(id);
  assert.equal(chat.getSnapshot().questionTurnId, turnId);
  assert.equal(chat.getSnapshot().sent?.choiceFor, turnId);
});

test("returning to a failed file turn in the same tab retains its retry files and error guidance", () => {
  const chat = createChatStore("alice", { session: storage(), history: storage() });
  const fixture = new File(["fictional file text"], "example.txt");
  const failure = chatResponseError(502, "Example provider unavailable");
  chat.update({ sent: { role: "user", content: "Read the fictional file", files: [fixture], attachments: [fixture.name] },
    files: [fixture], error: failure, draft: "Separate follow-up" });
  const original = chat.getSnapshot().conversationId;
  chat.newConversation();
  assert.equal(chat.getSnapshot().sent, null);
  assert.deepEqual(chat.getSnapshot().files, []);
  chat.openConversation(original);
  assert.equal(chat.getSnapshot().sent?.files[0], fixture);
  assert.equal(chat.getSnapshot().files[0], fixture);
  assert.deepEqual(chat.getSnapshot().error, failure);
  assert.equal(chat.getSnapshot().draft, "Separate follow-up");
});

test("editing a failed turn preserves its original conversation and separate draft", () => {
  const chat = createChatStore("alice", { session: storage(), history: storage() });
  chat.update({ messages: [{ role: "user", content: "Earlier question" }, { role: "assistant", content: "Earlier reply" }],
    sent: { role: "user", content: "Fix this failed question", files: [] }, error: interruptedChatError(), draft: "Keep my follow-up" });
  const original = chat.getSnapshot().conversationId;
  assert.equal(chat.editMessage(2), true);
  assert.equal(chat.getSnapshot().draft, "Fix this failed question");
  assert.equal(chat.getSnapshot().sent, null);
  assert.equal(chat.getSnapshot().messages.length, 2);
  const saved = chat.getSnapshot().conversations.find(({ id }) => id === original)!;
  assert.equal(saved.draft, "Keep my follow-up");
  assert.equal(saved.messages.at(-1)?.failed, true);
});

test("chat failures distinguish authentication, access, throttling, timeouts, and provider errors", () => {
  assert.equal(chatResponseError(401).signIn, true);
  for (const status of [400, 401, 403, 409, 413]) assert.equal(chatResponseError(status).retryable, false);
  for (const status of [200, 408, 429, 502, 503, 504]) assert.equal(chatResponseError(status).retryable, true);
  assert.equal(chatResponseError(504).title, "Reply timed out");
  assert.equal(chatResponseError(502, "Provider usage limit reached").message, "Provider usage limit reached");
  assert.equal(chatResponseError(502).provider, true);
  assert.equal(chatResponseError(403).provider, false);
});
