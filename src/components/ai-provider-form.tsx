"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AiProviderName } from "@/lib/ai-provider";

export function AiProviderForm({ encryptionReady, provider = "openai" }: { encryptionReady: boolean; provider?: AiProviderName }) {
  const title = provider === "openai" ? "OpenAI" : "Jev";
  const router = useRouter();
  const [apiKey, setApiKey] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiKey || pending) return;
    setPending(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/ai-provider", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", provider, apiKey }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not save the API key."); return; }
      setApiKey(""); setNotice(provider === "openai" ? "API key saved. AI features will use it on their next request." : "Jev API key saved."); router.refresh();
    } catch { setError("Could not save the API key. Try again."); }
    finally { setPending(false); }
  }
  return <form className="admin-key-form" onSubmit={save}>
    <label>{title} API key<input type="password" value={apiKey} autoComplete="off" spellCheck={false}
      minLength={20} maxLength={500} disabled={!encryptionReady || pending}
      onChange={(event) => setApiKey(event.target.value)} placeholder="Paste a new key to add or replace it" required /></label>
    <p className="field-hint">The key is sent only to this server and stored encrypted. It is never shown again.</p>
    <button className="button button-primary" disabled={!encryptionReady || pending || apiKey.length < 20}>
      {pending ? "Saving…" : provider === "openai" ? "Save API key" : "Save Jev API key"}</button>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice success" role="status">{notice}</p>}
  </form>;
}
