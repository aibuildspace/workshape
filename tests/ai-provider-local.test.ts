import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { aiProviderStatus, getAiApiKey, saveAiApiKey } from "../src/lib/ai-provider";

const directory = mkdtempSync(join(tmpdir(), "workshape-credential-test-"));
process.env.WORKSHAPE_DB = join(directory, "workshape.sqlite");

test("loopback development launcher creates a private persistent encryption key", () => {
  const previous = { nodeEnv: process.env.NODE_ENV, launcher: process.env.WORKSHAPE_DEV_LAUNCHER,
    publicUrl: process.env.WORKSHAPE_PUBLIC_URL, master: process.env.WORKSHAPE_CREDENTIAL_KEY };
  Object.assign(process.env, { NODE_ENV: "development" });
  process.env.WORKSHAPE_DEV_LAUNCHER = "1";
  delete process.env.WORKSHAPE_PUBLIC_URL;
  delete process.env.WORKSHAPE_CREDENTIAL_KEY;
  try {
    createAccount({ email: "owner@local-provider.invalid", name: "Owner", role: "function_owner",
      password: "Synthetic password only 123" });
    const owner = accountByEmail("owner@local-provider.invalid")!;
    assert.equal(aiProviderStatus(owner).encryptionReady, true);
    const path = join(directory, ".workshape-credentials-key");
    const localKey = readFileSync(path);
    assert.equal(localKey.length, 32);
    assert.equal(statSync(path).mode & 0o077, 0);
    saveAiApiKey(owner, "sk-synthetic-local-provider-key-001");
    assert.equal(getAiApiKey(), "sk-synthetic-local-provider-key-001");
    assert.deepEqual(readFileSync(path), localKey);
    process.env.WORKSHAPE_PUBLIC_URL = "https://workshape.example";
    assert.equal(aiProviderStatus(owner).encryptionReady, false);
  } finally {
    for (const [key, value] of Object.entries({ NODE_ENV: previous.nodeEnv,
      WORKSHAPE_DEV_LAUNCHER: previous.launcher, WORKSHAPE_PUBLIC_URL: previous.publicUrl,
      WORKSHAPE_CREDENTIAL_KEY: previous.master })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
