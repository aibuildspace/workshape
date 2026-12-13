import assert from "node:assert/strict";
import { test } from "node:test";
import { finishChatDraft } from "../src/components/workshape-chat-state";

test("finishing a chat reply preserves follow-up drafts and failed messages", () => {
  const original = { draft: "Find a form", draftInFlight: true };
  assert.deepEqual(finishChatDraft(original, true), { draft: "", draftInFlight: false });
  assert.deepEqual(finishChatDraft(original, false), { draft: "Find a form", draftInFlight: false });

  // Editing the composer while the first message is pending marks it as a new draft,
  // even when the new text happens to match the message that was sent.
  for (const draft of ["Another question", "Find a form", ""]) {
    assert.deepEqual(finishChatDraft({ draft, draftInFlight: false }, true), { draft, draftInFlight: false });
    assert.deepEqual(finishChatDraft({ draft, draftInFlight: false }, false), { draft, draftInFlight: false });
  }
});
