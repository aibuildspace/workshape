"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

export type JevCalibrationSummary = {
  id: string;
  model: string;
  current: boolean;
  passing: boolean;
  attempts: number;
  scored: number;
  correct: number;
  unavailable: number;
};

const downloads = "/api/admin/jev-calibration";

export function JevCalibrationForm({ providerReady, defaultModel, latest }: {
  providerReady: boolean; defaultModel: string; latest?: JevCalibrationSummary;
}) {
  const router = useRouter();
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => active.current?.abort(), []);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current) return;
    const data = new FormData(event.currentTarget);
    const file = data.get("labels");
    setError("");
    setNotice("");
    if (!(file instanceof File) || !file.size || file.size > 32 * 1024) {
      setError("Choose a reviewer labels JSON file under 32 KB.");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    try {
      let labels: unknown;
      try { labels = JSON.parse(await file.text()); }
      catch { setError("Choose a valid reviewer labels JSON file."); return; }
      const response = await fetch("/api/admin/ai-provider", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ action: "jev-calibration", model: data.get("model"), trials: Number(data.get("trials")), labels }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Could not complete calibration.");
        return;
      }
      setNotice("Holdout run complete.");
      router.refresh();
    } catch {
      if (controller.signal.aborted) setNotice("Holdout run cancelled.");
      else setError("Could not complete calibration. Try again.");
    } finally {
      active.current = null;
      setPending(false);
    }
  }

  return <>
    <p className="field-hint">Have reviewers score the fictional app-link outcomes independently. Record their reconciled scores in the label template.</p>
    <div className="ai-calibration-downloads">
      <a className="trace-control" href={`${downloads}?download=sheet`}>Download blind review sheet</a>
      <a className="trace-control" href={`${downloads}?download=labels`}>Download label template</a>
    </div>
    <form className="admin-key-form" onSubmit={(event) => void run(event)}>
      <label>Jev model to evaluate<input name="model" placeholder={defaultModel} maxLength={120} spellCheck={false} disabled={pending} /></label>
      <label>Reviewed labels<input type="file" name="labels" accept=".json,application/json" required disabled={pending} /></label>
      <label>Trials<select name="trials" defaultValue="1" disabled={pending}>
        <option value="1">1 trial</option><option value="2">2 trials</option><option value="3">3 trials</option>
      </select></label>
      <button type="submit" className="button button-primary" disabled={pending || !providerReady}>
        {pending ? "Running holdout…" : "Run Jev holdout"}
      </button>
      {pending && <button type="button" className="trace-control" onClick={() => active.current?.abort()}>Cancel run</button>}
      {!providerReady && <p className="field-hint">Save a Jev API key to run the holdout.</p>}
      {notice && <p className="notice success" role="status">{notice}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
    </form>
    {latest && <div className="ai-calibration-result">
      <strong>Latest holdout · {latest.model}</strong>
      <p className="muted">{latest.correct} of {latest.scored} scored replies agreed. {latest.scored} of {latest.attempts} attempts were scored.
        {latest.unavailable > 0 && ` ${latest.unavailable} unavailable.`}</p>
      <p className="muted">{latest.passing ? "Passing report available for the pilot." : latest.current
        ? "This report did not pass the pilot checks." : "Run the current app-link holdout to qualify this model for the pilot."}</p>
      <a className="trace-control" href={`${downloads}?download=report&run=${latest.id}`}>Download latest report</a>
    </div>}
  </>;
}
