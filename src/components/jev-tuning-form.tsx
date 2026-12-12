"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { date } from "../../app/ai-activity/display";
import type { jevTuningSettings } from "@/lib/ai-jev-tuning";

type TuningSettings = ReturnType<typeof jevTuningSettings>;
type TuningHistory = TuningSettings["history"];
type TuningRun = TuningHistory["runs"][number];
const materials = "/api/admin/jev-calibration";
const decisions = {
  eligible: "Eligible to use. The tuned scorer improved on base Jev and passed the holdout checks.",
  insufficient_data: "Jev returned too few usable development judgments. Check the provider and run again.",
  model_mismatch: "Jev did not return one consistent model version. Run again with a pinned model.",
  holdout_failed: "The tuned scorer did not meet the holdout requirements.",
  outdated: "Train again to use the current rubric and examples.",
};
const runStatuses: Record<TuningRun["decision"], string> = {
  eligible: "Eligible",
  insufficient_data: "Insufficient data",
  model_mismatch: "Model mismatch",
  holdout_failed: "Holdout failed",
  outdated: "Outdated",
};

async function readLabels(file: FormDataEntryValue | null, label: string): Promise<unknown> {
  if (!(file instanceof File) || !file.size || file.size > 32 * 1024)
    throw new Error(`Choose a ${label} labels JSON file under 32 KB.`);
  try { return JSON.parse(await file.text()); }
  catch { throw new Error(`Choose a valid ${label} labels JSON file.`); }
}

function RunComparison({ run, activeId, canSelect, select }: {
  run: TuningRun; activeId?: string; canSelect: boolean; select: (id: string) => void;
}) {
  return <div className="ai-calibration-result">
    {run.model !== run.requestedModel && <p className="muted">Requested model · {run.requestedModel}</p>}
    <p className="muted">{run.developmentAvailable} of {run.developmentTotal} development responses were usable.</p>
    <p>Base Jev · {run.base.correct} correct, {run.base.scored} of {run.base.attempts} scored</p>
    {run.tuned && <p>Tuned Jev · {run.tuned.correct} correct, {run.tuned.scored} of {run.tuned.attempts} scored</p>}
    {run.changes && <p className="muted">Holdout cases · {run.changes.improved} improved, {run.changes.regressed} regressed</p>}
    {Boolean(run.tuned?.badHighScores) && <p className="muted">Tuned Jev gave 3/3 to {run.tuned?.badHighScores} replies reviewed as 1/3.</p>}
    <p className="muted">{decisions[run.decision]}</p>
    <div className="ai-calibration-downloads">
      {run.decision === "eligible" && run.id !== activeId && <button type="button" className="button button-secondary"
        disabled={!canSelect} onClick={() => select(run.id)}>Use tuned scorer</button>}
      <a className="trace-control" href={`${materials}?download=tuning-report&run=${run.id}`}>Download tuning report</a>
    </div>
  </div>;
}

function EarlierTuningRuns({ initial, activeId, canSelect, select }: {
  initial: TuningHistory; activeId?: string; canSelect: boolean; select: (id: string) => void;
}) {
  const [extra, setExtra] = useState<TuningHistory>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);
  const before = (extra ?? initial).nextBefore;
  const runs = [...initial.runs.slice(1), ...(extra?.runs ?? [])];

  async function load() {
    if (!before || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch(`${materials}?view=tuning-history&before=${encodeURIComponent(before)}`,
        { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("Tuning history unavailable");
      const next: TuningHistory = await response.json();
      if (controller.signal.aborted) return;
      setExtra((previous) => ({ runs: [...(previous?.runs ?? []), ...next.runs], nextBefore: next.nextBefore }));
      setNotice(`Loaded ${next.runs.length} earlier runs.`);
    } catch {
      if (!controller.signal.aborted) setError("Could not load earlier runs. Try again.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  if (!runs.length) return null;
  return <details>
    <summary>Earlier tuning runs</summary>
    <ul className="ai-jev-run-list">
      {runs.map((run) => <li key={run.id}>
        <details>
          <summary>
            {run.model ?? run.requestedModel}
            <small><time dateTime={run.startedAt}>{date(run.startedAt)}</time>
              {" · "}{run.id === activeId ? "Active" : runStatuses[run.decision]}</small>
          </summary>
          <RunComparison run={run} activeId={activeId} canSelect={canSelect} select={select} />
        </details>
      </li>)}
    </ul>
    {initial.nextBefore && <button type="button" className="trace-control" aria-disabled={loading || !before} onClick={() => void load()}>
      {loading ? "Loading earlier runs…" : before ? "Load earlier runs" : "All runs loaded"}
    </button>}
    <span className="sr-only" role="status">{notice}</span>
    {error && <p className="notice error" role="alert">{error}</p>}
  </details>;
}

export function JevTuningForm({ providerReady, defaultModel, tuning }: {
  providerReady: boolean; defaultModel: string; tuning: TuningSettings;
}) {
  const router = useRouter();
  const request = useRef<AbortController>(null);
  const [pending, setPending] = useState<"training" | "selecting">();
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), []);

  async function submit(action: "training" | "selecting", input: () => Promise<Record<string, unknown>>, success: string) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(action);
    setNotice("");
    setError("");
    try {
      const body = JSON.stringify(await input());
      const response = await fetch("/api/admin/ai-provider", {
        method: "POST", headers: { "Content-Type": "application/json" }, body, signal: controller.signal,
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Could not save Jev tuning. Try again.");
        if (action === "selecting" && response.status === 409) router.refresh();
        return;
      }
      setNotice(success);
      router.refresh();
    } catch (error) {
      if (controller.signal.aborted) setNotice("Tuning cancelled.");
      else setError(error instanceof Error && error.message.startsWith("Choose")
        ? error.message : "Could not complete Jev tuning. Try again.");
    } finally {
      request.current = null;
      setPending(undefined);
    }
  }

  function train(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void submit("training", async () => ({
      action: "jev-tuning", model: data.get("model"),
      developmentLabels: await readLabels(data.get("development"), "development"),
      holdoutLabels: await readLabels(data.get("holdout"), "holdout"),
    }), "Training complete. Review the holdout result before choosing a scorer.");
  }

  function select(runId: string | null) {
    void submit("selecting", async () => ({ action: "jev-tuning-selection", runId, revision: tuning.revision }),
      runId ? "Tuned scorer active for your fictional assessments." : "Base Jev restored for your fictional assessments.");
  }

  const { active, history } = tuning;
  const latest = history.runs[0];
  const canSelect = !pending && providerReady;
  return <>
    <p className="field-hint">Use reviewed development examples to train a Workshape calibration for Jev. Use independently reviewed holdout examples to compare both scorers before activation.</p>
    <div className="ai-jev-selection">
      <p className="muted">{active ? <>Your fictional assessments use tuned Jev · {active.model}<br />
        Run started <time dateTime={active.startedAt}>{date(active.startedAt)}</time></> : "Your fictional assessments use base Jev."}</p>
      {active && <button type="button" className="trace-control" disabled={Boolean(pending)} onClick={() => select(null)}>
        Return to base Jev
      </button>}
    </div>
    <form className="admin-key-form" onSubmit={train}>
      <label>Jev model to train against<input name="model" placeholder={defaultModel} maxLength={120} spellCheck={false} disabled={Boolean(pending)} /></label>
      {(["development", "holdout"] as const).map((split) => <div key={split}>
        <label>{split === "development" ? "Reviewed development labels" : "Reviewed holdout labels"}
          <input type="file" name={split} accept=".json,application/json" required disabled={Boolean(pending)} />
        </label>
        <div className="ai-calibration-downloads">
          <a className="trace-control" href={`${materials}?download=tuning-sheet&split=${split}`}>Download {split} cases</a>
          <a className="trace-control" href={`${materials}?download=tuning-labels&split=${split}`}>Download {split} label template</a>
        </div>
      </div>)}
      <div className="ai-calibration-downloads">
        <button type="submit" className="button button-primary" disabled={Boolean(pending) || !providerReady}>
          {pending === "training" ? "Training and evaluating…" : "Train and evaluate"}
        </button>
        {pending === "training" && <button type="button" className="trace-control" onClick={() => request.current?.abort()}>Cancel training</button>}
      </div>
      {!providerReady && <p className="field-hint">Save a Jev API key to train a scorer.</p>}
    </form>
    {latest && <div className="ai-calibration-result">
      <strong>Latest comparison · {latest.model ?? latest.requestedModel}</strong>
      <p className="muted"><time dateTime={latest.startedAt}>{date(latest.startedAt)}</time>{latest.id === active?.id && " · Active"}</p>
      <RunComparison run={latest} activeId={active?.id} canSelect={canSelect} select={select} />
    </div>}
    <EarlierTuningRuns key={latest?.id} initial={history} activeId={active?.id} canSelect={canSelect} select={select} />
    {notice && <p className="notice success" role="status">{notice}</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
  </>;
}
