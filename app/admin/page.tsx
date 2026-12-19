import { assistantEnabled } from "@/lib/assistant-settings";
import { reportBuilderEnabled } from "@/lib/report-settings";
import { assistantSetting } from "../tools/ask-a-question/actions";
import { builderSetting } from "../tools/report-builder/actions";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AiProviderForm } from "@/components/ai-provider-form";
import { JevPilotForm, ModelRoutingForm } from "@/components/ai-settings-forms";
import { JevCalibrationForm } from "@/components/jev-calibration-form";
import { JevTuningForm } from "@/components/jev-tuning-form";
import { Shell } from "@/components/shell";
import { aiProviderStatus } from "@/lib/ai-provider";
import { aiModelRoute } from "@/lib/ai-model-routing";
import { appLinkHoldout } from "@/lib/ai-chat-calibration-fixtures";
import { approvedJevReport, jevPilotSettings } from "@/lib/ai-chat-scoring";
import { latestJevCalibration } from "@/lib/ai-jev-calibration";
import { jevTuningSettings } from "@/lib/ai-jev-tuning";
import { savedModelRouting } from "@/lib/ai-settings";
import { currentWebSession } from "@/lib/web-auth";

export default async function AdminPage() {
  const session = await currentWebSession();
  if (!session) redirect("/login");
  if (session.impersonating || session.signedIn.role !== "function_owner") notFound();
  const actor = session.signedIn;
  const assistant=assistantEnabled();
  const builder=reportBuilderEnabled();
  const provider = aiProviderStatus(actor);
  const routing = savedModelRouting();
  const jev = aiProviderStatus(actor, "jev");
  const pilot = await jevPilotSettings(actor);
  const latestRun = latestJevCalibration(actor);
  const metrics = latestRun?.report.judges.jev;
  const resolvedModel = metrics?.models.length === 1 ? metrics.models[0] : null;
  const latest = latestRun && metrics ? { id: latestRun.id, model: resolvedModel ?? latestRun.model,
    current: latestRun.report.datasetFingerprint === appLinkHoldout.datasetFingerprint && latestRun.report.rubric === appLinkHoldout.rubric.version,
    passing: Boolean(resolvedModel && approvedJevReport(latestRun.report, resolvedModel)),
    attempts: metrics.attempts, scored: metrics.scored, correct: metrics.correct, unavailable: metrics.unavailable } : undefined;
  return <Shell actor={actor} section="admin">
    <header className="workspace-heading admin-heading"><div><p className="eyebrow">Workspace</p><h1>Administration</h1>
      <p>Configure the AI provider and review who can manage department resources.</p></div></header>
    <div className="admin-grid">
      <section className="panel content-panel" aria-labelledby="admin-ai-title"><h2 id="admin-ai-title">AI provider</h2>
        <p className="muted">{provider.configured ? provider.source === "saved"
          ? `A saved key ending in ${provider.keyHint} is active.` : "A server environment key is active."
          : provider.hasSavedKey ? "A saved key exists but cannot be unlocked. Check the server encryption key."
            : "Add an OpenAI API key to enable chat, drafting, and suggestions."}</p>
        {!provider.encryptionReady && <p className="notice">Set <code>WORKSHAPE_CREDENTIAL_KEY</code> on the server to enable secure key storage. Generate a 32-byte base64 value and restart the app.</p>}
        <AiProviderForm encryptionReady={provider.encryptionReady} />
        <details>
          <summary>Model routing</summary>
          <ModelRoutingForm saved={routing && { ...routing }} active={{ defaultModel: aiModelRoute("default").model,
            fastModel: aiModelRoute("fast").model, reasoningModel: aiModelRoute("reasoning").model }} />
        </details>
      </section>
      <section className="panel content-panel" aria-labelledby="admin-jev-title"><h2 id="admin-jev-title">Jev scoring</h2>
        <p className="muted">{jev.source === "saved" ? `A saved Jev key ending in ${jev.keyHint} is active.` :
          jev.source === "environment" ? "A server environment key is active." :
            jev.hasSavedKey ? "The saved Jev key cannot be unlocked." : "Add a Jev API key to run assessments."}</p>
        {!jev.encryptionReady && <p className="notice">Set <code>WORKSHAPE_CREDENTIAL_KEY</code> on the server to save a key here.</p>}
        <AiProviderForm provider="jev" encryptionReady={jev.encryptionReady} />
        <details>
          <summary>Train reply scoring</summary>
          <JevTuningForm providerReady={jev.configured} defaultModel={pilot.effectiveModel} tuning={jevTuningSettings(actor)} />
        </details>
        <details>
          <summary>Calibration</summary>
          <JevCalibrationForm providerReady={jev.configured} defaultModel={pilot.effectiveModel} latest={latest} />
        </details>
        <details>
          <summary>Automatic scoring pilot</summary>
          <JevPilotForm pilot={pilot} providerReady={jev.configured} passingRun={latest?.passing ? { id: latest.id, model: latest.model } : undefined} />
        </details>
        <p className="muted">{jev.configured && pilot.enabled && pilot.passing
          ? `App-link scoring is available for user opt-in · ${pilot.effectiveModel}`
          : "Automatic app-link scoring is paused."}</p>
      </section>
      <section className="panel content-panel" aria-labelledby="admin-tools-title">
        <h2 id="admin-tools-title">Enterprise tools</h2>
        <h3>AI assistant · {assistant ? "On" : "Off"}</h3>
        <p className="muted">On by default for signed-in users. Controls Ask Daywide on Home, the chat sidebar and Ask a question.
          Turning it off keeps local history and leaves the report builder and other AI tools unchanged.</p>
        <form action={assistantSetting}>
          <button className="button button-secondary" name="enabled" value={assistant ? "off" : "on"}>
            {assistant ? "Turn off AI assistant" : "Turn on AI assistant"}
          </button>
        </form>
        <h3>AI report builder · {builder ? "On" : "Off"}</h3>
        <p className="muted">Available by default to all signed-in users. Source permissions apply to every report.
          Turning this off hides the builder and saved reports while retaining their versions.</p>
        <form action={builderSetting}>
          <button className="button button-secondary" name="enabled" value={builder ? "off" : "on"}>
            {builder ? "Turn off report builder" : "Turn on report builder"}
          </button>
        </form>
      </section>
      <section className="panel content-panel" aria-labelledby="admin-access-title"><h2 id="admin-access-title">Permissions</h2>
        <p className="muted">Manage table policies, review effective access, and find department membership controls.</p>
        <Link className="text-link" href="/admin/permissions">Open permissions →</Link>
      </section>
      <section className="panel content-panel" aria-labelledby="admin-tables-title"><h2 id="admin-tables-title">Table configuration</h2>
        <p className="muted">Edit the local dbt schema and run data tests.</p>
        <Link className="text-link" href="/admin/tables">Open table configuration →</Link>
      </section>
    </div>
  </Shell>;
}
