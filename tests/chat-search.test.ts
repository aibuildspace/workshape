import assert from "node:assert/strict";
import { test } from "node:test";
import { chatMessageMatches, chatSearchParts, chatSearchPreview, chatTextMatches } from "../src/lib/chat-search";

test("chat search treats punctuation as literal text and searches both sides of a conversation", () => {
  const messages = [{ content: "Review [draft] (v2)?" }, { content: "The [DRAFT] is ready.\nNext step: review." }, { content: "Another reply" }];
  assert.deepEqual(chatMessageMatches(messages, " [draft] "), [0, 1]);
  assert.deepEqual(chatMessageMatches(messages, "(v2)?"), [0]);
  assert.equal(chatTextMatches("anything", ".*"), false);
  assert.deepEqual(chatMessageMatches(messages, "   "), []);
  for (const query of ["\\", "$", "^", "+", "{", "|", "]"]) assert.equal(chatTextMatches(`Literal ${query}`, query), true);
});

test("search highlights retain original Unicode, line breaks, and HTML as plain text", () => {
  const text = "😀 Review\nCAFÉ <b>review</b>";
  const parts = chatSearchParts(text, "review");
  assert.equal(parts.map((part) => part.text).join(""), text);
  assert.deepEqual(parts.filter((part) => part.match).map((part) => part.text), ["Review", "review"]);
  assert.equal(chatTextMatches(text, "café"), true);
  assert.deepEqual(chatSearchParts(text, "<b>").filter((part) => part.match).map((part) => part.text), ["<b>"]);
  assert.deepEqual(chatSearchParts(text, ""), [{ text, match: false }]);
});

test("history previews show a late match rather than hiding it behind the opening text", () => {
  const text = `${"Earlier context. ".repeat(30)}The distinctive phrase is here. ${"More context. ".repeat(30)}`;
  const preview = chatSearchPreview(text, "distinctive phrase");
  assert.ok(preview.includes("distinctive phrase"));
  assert.ok(preview.startsWith("…"));
  assert.ok(preview.endsWith("…"));
  assert.ok(preview.length < text.length);
  assert.equal(chatSearchPreview(text, "no match"), text);
});
