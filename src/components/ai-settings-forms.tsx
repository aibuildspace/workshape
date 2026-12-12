"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import type { savedModelRouting } from "@/lib/ai-settings";
import type { jevPilotSettings } from "@/lib/ai-chat-scoring";

function useAiSettings(revision: number, success: string) {
  const router = useRouter();
  const [savedRevision, setRevision] = useState(revision);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  async function submit(getInput: () => Promise<Record<string, unknown>>) {
    if (pending) return false;
    setPending(true);
    setNotice("");
    setError("");
    try {
      const input = await getInput();
      const response = await fetch("/api/admin/ai-provider", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, revision: savedRevision }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Could not save AI settings.");
        return false;
      }
      setRevision(result.revision);
      setNotice(success);
      router.refresh();
      return true;
    } catch (error) {
      setError(error instanceof ReportInputError ? error.message : "Could not save AI settings. Try again.");
      return false;
    } finally {
      setPending(false);
    }
  }
  return { submit, pending, notice, error };
}

class ReportInputError extends Error {}

function SaveStatus({ pending, error, notice, label }: { pending: boolean; error: string; notice: string; label: string }) {
  return <>
    <button className="button button-primary" type="submit" disabled={pending}>{pending ? "Saving…" : label}</button>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice success" role="status">{notice}</p>}
  </>;
}

export function ModelRoutingForm({ saved, active }: {
  saved: ReturnType<typeof savedModelRouting>; active: { defaultModel: string; fastModel: string; reasoningModel: string };
}) {
  const settings = useAiSettings(saved?.revision ?? 0, "Model routing saved.");
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void settings.submit(async () => ({ action: "routing", defaultModel: data.get("defaultModel"),
      fastModel: data.get("fastModel"), reasoningModel: data.get("reasoningModel") }));
  }
  return <form className="admin-key-form" onSubmit={save}>
    <p className="field-hint">Leave a model blank to inherit its server setting.</p>
    <label>Default model<input name="defaultModel" defaultValue={saved?.defaultModel ?? ""} maxLength={120}
      placeholder={active.defaultModel} spellCheck={false} disabled={settings.pending} /></label>
    <label>Fast model<input name="fastModel" defaultValue={saved?.fastModel ?? ""} maxLength={120}
      placeholder={active.fastModel} spellCheck={false} disabled={settings.pending} /></label>
    <label>Reasoning model<input name="reasoningModel" defaultValue={saved?.reasoningModel ?? ""} maxLength={120}
      placeholder={active.reasoningModel} spellCheck={false} disabled={settings.pending} /></label>
    <SaveStatus {...settings} label="Save model routing" />
  </form>;
}

type JevSettings = Awaited<ReturnType<typeof jevPilotSettings>>;

export function JevPilotForm({ pilot, providerReady, passingRun }: {
  pilot: JevSettings; providerReady: boolean; passingRun?: { id: string; model: string };
}) {
  const settings = useAiSettings(pilot.revision, "Jev pilot settings saved.");
  const [reportFile, setReportFile] = useState<File>();
  const [selectedRun, setSelectedRun] = useState<{ id: string; model: string }>();
  const reportInput = useRef<HTMLInputElement>(null);
  const [model, setModel] = useState(pilot.model);
  const [enabled, setEnabled] = useState(pilot.enabled);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await settings.submit(async () => {
      let report: unknown;
      if (reportFile) {
        if (reportFile.size > 240 * 1024) throw new ReportInputError("Choose a calibration JSON report under 240 KB.");
        try { report = JSON.parse(await reportFile.text()); }
        catch { throw new ReportInputError("Choose a valid calibration JSON report."); }
        if (!report || typeof report !== "object" || Array.isArray(report))
          throw new ReportInputError("Choose a valid calibration JSON report.");
      }
      return { action: "jev-pilot", model, enabled, report, calibrationRunId: selectedRun?.id };
    });
    if (saved) {
      setReportFile(undefined);
      setSelectedRun(undefined);
      if (reportInput.current) reportInput.current.value = "";
    }
  }
  const passing = pilot.passing;
  const status = passing
    ? `${passing.correct} of ${passing.scored} scored examples agreed across ${passing.attempts} attempts.`
    : pilot.source ? "Run the current app-link holdout for this model or upload a passing report." : "Add a passing reviewed app-link holdout report to enable scoring.";
  return <form className="admin-key-form" onSubmit={save}>
    <label>Jev model ID<input name="model" value={model} onChange={(event) => setModel(event.target.value)}
      placeholder={pilot.effectiveModel} maxLength={120} spellCheck={false} disabled={settings.pending} /></label>
    <p className="field-hint">{status}</p>
    <label>Reviewed holdout report<input ref={reportInput} name="report" type="file" accept=".json,application/json"
      onChange={(event) => { setReportFile(event.target.files?.[0]); setSelectedRun(undefined); }} disabled={settings.pending} /></label>
    {passingRun && <button type="button" className="trace-control" disabled={settings.pending} onClick={() => {
      setSelectedRun(passingRun);
      setModel(passingRun.model);
      setReportFile(undefined);
      if (reportInput.current) reportInput.current.value = "";
    }}>Use latest passing holdout</button>}
    {selectedRun && <p className="field-hint" role="status">Selected holdout for {selectedRun.model}.</p>}
    <label className="admin-check-option"><input type="checkbox" checked={enabled} disabled={settings.pending || !providerReady && !enabled}
      onChange={(event) => setEnabled(event.target.checked)} /> Enable automatic app-link scoring</label>
    <p className="field-hint">Users still choose whether to score their app links in chat.</p>
    <SaveStatus {...settings} label="Save Jev pilot" />
  </form>;
}
