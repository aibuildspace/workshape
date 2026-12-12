import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createOpenAI } from "@ai-sdk/openai";
import { defaultAiModel } from "./ai-model-routing";
import type { Actor } from "./accounts";
import { tracedLanguageModel } from "./ai-model-trace";
import { db, transaction } from "./db";
import { WorkflowError } from "./workflow";

export type AiProviderName = "openai" | "jev";
type ProviderRow = { encrypted_key: string; key_hint: string; updated_at: string };

function environmentKey(provider: AiProviderName) {
  return (provider === "openai" ? process.env.OPENAI_API_KEY : process.env.WORKSHAPE_JEV_API_KEY)?.trim() || null;
}

function keyContext(provider: AiProviderName) {
  return Buffer.from(`workshape:${provider}-api-key:v1`);
}

function credentialKey() {
  const encoded = process.env.WORKSHAPE_CREDENTIAL_KEY;
  if (!encoded) {
    if (process.env.NODE_ENV !== "development" || process.env.WORKSHAPE_DEV_LAUNCHER !== "1" ||
      process.env.WORKSHAPE_PUBLIC_URL || process.env.WORKSHAPE_DB === ":memory:") return null;
    const directory = dirname(resolve(process.env.WORKSHAPE_DB || "data/workshape.sqlite"));
    const path = join(directory, ".workshape-credentials-key");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    try { writeFileSync(path, randomBytes(32), { flag: "wx", mode: 0o600 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    if (statSync(path).mode & 0o077) throw new WorkflowError("The local credential key must be readable only by the server user.", 503);
    const local = readFileSync(path);
    if (local.length !== 32) throw new WorkflowError("The local credential encryption key is invalid.", 503);
    return local;
  }
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded.trim())
    throw new WorkflowError("The server credential encryption key is invalid.", 503);
  return key;
}

function storedRow(provider: AiProviderName) {
  return db().prepare("SELECT encrypted_key, key_hint, updated_at FROM ai_provider_settings WHERE provider = ?")
    .get(provider) as ProviderRow | undefined;
}

function encryptApiKey(apiKey: string, key: Buffer, provider: AiProviderName) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(keyContext(provider));
  const encrypted = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"),
    encrypted.toString("base64")].join(".");
}

function decryptApiKey(value: string, key: Buffer, provider: AiProviderName) {
  try {
    const [version, ivText, tagText, dataText, extra] = value.split(".");
    if (version !== "v1" || extra !== undefined || !ivText || !tagText || !dataText) throw new Error();
    const iv = Buffer.from(ivText, "base64");
    const tag = Buffer.from(tagText, "base64");
    if (iv.length !== 12 || tag.length !== 16) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(keyContext(provider)); decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(Buffer.from(dataText, "base64")), decipher.final()]).toString("utf8");
  } catch { throw new WorkflowError("The saved AI key cannot be unlocked. Check the server credential encryption key.", 503); }
}

export function getAiApiKey(provider: AiProviderName = "openai") {
  const row = storedRow(provider);
  if (row) {
    const key = credentialKey();
    if (key) return decryptApiKey(row.encrypted_key, key, provider);
  }
  return environmentKey(provider);
}

export function aiProviderAvailable(provider: AiProviderName = "openai") {
  try { return Boolean(getAiApiKey(provider)); }
  catch { return false; }
}

export function aiModel(model = defaultAiModel()) {
  const apiKey = getAiApiKey();
  if (!apiKey) throw new WorkflowError("AI is not configured. Ask an administrator to add a provider key.", 503);
  return tracedLanguageModel(createOpenAI({ apiKey })(model));
}

export function aiProviderStatus(actor: Actor, provider: AiProviderName = "openai") {
  if (actor.role !== "function_owner") throw new WorkflowError("AI provider settings are unavailable.", 404);
  const row = storedRow(provider);
  let encryptionReady = false;
  try { encryptionReady = Boolean(credentialKey()); } catch { /* Show the configuration blocker. */ }
  const configured = aiProviderAvailable(provider);
  return { source: !configured ? "none" as const : row && encryptionReady ? "saved" as const :
    environmentKey(provider) ? "environment" as const : "none" as const,
    hasSavedKey: Boolean(row), keyHint: row?.key_hint ?? null, updatedAt: row?.updated_at ?? null,
    encryptionReady, configured };
}

export function saveAiApiKey(actor: Actor, raw: unknown, provider: AiProviderName = "openai") {
  if (actor.role !== "function_owner") throw new WorkflowError("AI provider settings are unavailable.", 404);
  if (typeof raw !== "string" || raw.length < 20 || raw.length > 500 || /\s/.test(raw))
    throw new WorkflowError("Enter a valid API key without spaces, up to 500 characters.", 400);
  const key = credentialKey();
  if (!key) throw new WorkflowError("Configure WORKSHAPE_CREDENTIAL_KEY on the server before saving an API key.", 503);
  const encrypted = encryptApiKey(raw, key, provider);
  const hint = raw.slice(-4);
  const timestamp = new Date().toISOString();
  transaction(() => {
    const action = storedRow(provider) ? "replaced" : "saved";
    db().prepare(`INSERT INTO ai_provider_settings (provider, encrypted_key, key_hint, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(provider) DO UPDATE SET encrypted_key = excluded.encrypted_key,
      key_hint = excluded.key_hint, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .run(provider, encrypted, hint, actor.id, timestamp);
    db().prepare("INSERT INTO ai_provider_events (provider, actor_id, action, created_at) VALUES (?, ?, ?, ?)")
      .run(provider, actor.id, action, timestamp);
  });
  return { configured: true, keyHint: hint };
}
