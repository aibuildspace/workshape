import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { aiProviderAvailable, aiProviderStatus, getAiApiKey, saveAiApiKey } from "../src/lib/ai-provider";
import { db } from "../src/lib/db";

process.env.WORKSHAPE_DB = ":memory:";

test("only the function owner stores an encrypted provider key and can rotate it", () => {
  const originalMaster = process.env.WORKSHAPE_CREDENTIAL_KEY;
  const originalProvider = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  process.env.WORKSHAPE_CREDENTIAL_KEY = randomBytes(32).toString("base64");
  try {
    const password = "Synthetic password only 123";
    createAccount({ email: "owner@provider-fixture.invalid", name: "Owner", role: "function_owner", password });
    createAccount({ email: "member@provider-fixture.invalid", name: "Member", role: "employee", password });
    const owner = accountByEmail("owner@provider-fixture.invalid")!;
    const member = accountByEmail("member@provider-fixture.invalid")!;
    const first = "sk-synthetic-private-key-for-tests-001";
    const second = "sk-synthetic-private-key-for-tests-002";
    assert.throws(() => saveAiApiKey(member, first), /unavailable/);
    assert.throws(() => aiProviderStatus(member), /unavailable/);
    assert.equal(aiProviderAvailable(), false);
    saveAiApiKey(owner, first);
    assert.equal(getAiApiKey(), first);
    assert.equal(aiProviderStatus(owner).keyHint, "-001");
    assert.equal(aiProviderAvailable(), true);
    const stored = db().prepare("SELECT encrypted_key FROM ai_provider_settings WHERE provider = 'openai'")
      .get() as { encrypted_key: string };
    assert.equal(stored.encrypted_key.includes(first), false);
    saveAiApiKey(owner, second);
    assert.equal(getAiApiKey(), second);
    assert.deepEqual((db().prepare("SELECT action FROM ai_provider_events ORDER BY id").all() as { action: string }[])
      .map((row) => row.action), ["saved", "replaced"]);
    process.env.WORKSHAPE_CREDENTIAL_KEY = randomBytes(32).toString("base64");
    assert.throws(() => getAiApiKey(), /cannot be unlocked/);
    assert.equal(aiProviderAvailable(), false);
  } finally {
    if (originalMaster === undefined) delete process.env.WORKSHAPE_CREDENTIAL_KEY;
    else process.env.WORKSHAPE_CREDENTIAL_KEY = originalMaster;
    if (originalProvider === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalProvider;
  }
});
