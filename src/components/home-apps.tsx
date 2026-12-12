import Link from "next/link";
import { publishedAppRegisterHref } from "@/lib/app-register";
import { processTemplates } from "@/lib/process-templates";

type HomeApp = { id: string; name: string; purpose: string };

export function HomeApps({ apps, canCreate, canSubmit, showTemplates }: {
  apps: HomeApp[]; canCreate: boolean; canSubmit: boolean; showTemplates: boolean;
}) {
  const starter = !apps.length && canCreate && showTemplates;
  return <section className="dashboard-panel" aria-labelledby="dashboard-apps">
    <div className="dashboard-panel-header">
      <h2 id="dashboard-apps">{starter ? "Start with a template" : "Published apps"}</h2>
      {apps.length > 0 && <Link className="text-link" href={publishedAppRegisterHref}>App register <span aria-hidden="true">→</span></Link>}
    </div>
    {apps.length ? <ul className="dashboard-list">{apps.map((app) => <li key={app.id}>
      <Link href={`/processes/${app.id}/request?from=home`}>
        <span className="dashboard-row-copy"><strong><span className="sr-only">{canSubmit ? "Start request for " : "View form for "}</span>{app.name}</strong><small>{app.purpose}</small></span>
        <span className="dashboard-arrow" aria-hidden="true">→</span>
      </Link>
    </li>)}</ul> : starter ? <ul className="dashboard-list">{processTemplates.map((template) => <li key={template.id}>
      <Link href={`/processes/new?template=${template.id}`}>
        <span className="dashboard-row-copy"><strong>{template.title}</strong><small>{template.route}</small></span>
        <span className="dashboard-arrow" aria-hidden="true">→</span>
      </Link>
    </li>)}</ul> : <p className="dashboard-empty muted">Request forms appear here after an owner publishes them.</p>}
  </section>;
}
