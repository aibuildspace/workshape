import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AppTemplateInstaller } from "@/components/app-template-installer";
import { formatTimestamp } from "@/components/case-display";
import { DepartmentGeneralSettings } from "@/components/department-general-settings";
import { DepartmentLibrarySettings } from "@/components/department-library-settings";
import { DomainMembers } from "@/components/domain-members";
import { SetupWizard } from "@/components/setup-wizard";
import { Shell } from "@/components/shell";
import { displayAccountEmail } from "@/lib/account-display";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { departmentBackHref, departmentSettingsHref, departmentSettingsTabs } from "@/lib/department-navigation";
import { departmentToolHistory } from "@/lib/module-setup";
import { membershipContext } from "@/lib/resource-permissions";
import { toolObjectCatalog } from "@/lib/resource-links";
import { requireActor } from "@/lib/web-auth";
import { appTemplateInstallations, domainSettings, WorkflowError } from "@/lib/workflow";

export default async function DepartmentSettingsPage({ params, searchParams }: PageProps<"/modules/[id]/settings">) {
  const actor = await requireActor();
  const { id } = await params;
  const query = await searchParams;
  const tab = departmentSettingsTabs.find((item) => item.id === query.tab)?.id ?? "general";
  let department;
  try { department = domainSettings(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  if (!department.canManage && tab !== "members") {
    if (query.tab === undefined && query.rename === undefined) redirect(departmentSettingsHref(id, "members", query));
    notFound();
  }
  const membership = tab === "members" && department.canManage ? membershipContext(actor, id, query.person) : null;
  const fromAgent = department.canManage && query.from === "agent";
  const back = fromAgent ? `/modules/${id}?view=agents&build=open` : departmentBackHref(id, "apps", query);
  const tabs = departmentSettingsTabs.filter((item) => department.canManage || item.id === "members");
  const settingsHref = (section: typeof tab) => departmentSettingsHref(id, section, query, { fromAgent });
  const library = tab === "tools" ? toolObjectCatalog(actor, id) : undefined;
  const history = library ? departmentToolHistory(actor, id) : [];
  const canInstallForms = actor.role === "function_owner";

  return <Shell actor={actor} section="modules">
    <div className="department-settings-page">
      <header className="workspace-heading catalog-heading">
        <div>
          <Link className="text-link back-link" href={back}>← {fromAgent ? "Agent setup" : department.name}</Link>
          <h1>Department settings</h1>
          <p className="muted">{department.name}</p>
        </div>
      </header>
      {tabs.length > 1 && <nav className="workspace-view-nav" aria-label="Department settings">
        {tabs.map((item) => <Link key={item.id} href={settingsHref(item.id)}
          aria-current={item.id === tab ? "page" : undefined}>{item.label}</Link>)}
      </nav>}
      {tab === "general" && <section className="panel content-panel" aria-labelledby="department-general-heading">
        <h2 id="department-general-heading">General</h2>
        <DepartmentGeneralSettings key={`${id}:${query.rename === "1"}`} actorId={actor.id}
          department={{ id, name: department.name, description: department.description, revision: department.revision }}
          renameRequested={query.rename === "1"} />
      </section>}
      {tab === "members" && <div className="panel content-panel">
        <DomainMembers key={`${id}:${query.person ?? ""}`} domainId={id} context={membership}
          members={department.members.map((member) => ({ ...member, email: displayAccountEmail(member.email) }))} />
      </div>}
      {library && <>
        <DepartmentLibrarySettings domainId={id} catalog={library} />
        {aiProviderAvailable() && <details className="panel content-panel department-settings-details">
          <summary>Plan tool setup with AI</summary>
          <SetupWizard modules={[]} canCreateModule={false} aiAvailable department={{ id, name: department.name }}
            returnHref={settingsHref("tools")} />
        </details>}
        {history.length > 0 && <details className="panel content-panel department-settings-details">
          <summary>Recent tool changes</summary>
          <ul className="department-settings-list">{history.map((entry) => <li key={entry.id}><div>
            <strong>{entry.name} {entry.operation}{entry.manifestVersion !== null && ` · v${entry.manifestVersion}`}</strong><small>{entry.actorName} · {formatTimestamp(entry.at)}</small>
          </div></li>)}</ul>
        </details>}
      </>}
      {tab === "forms" && <section className="panel content-panel" aria-labelledby="department-form-settings">
        <h2 id="department-form-settings">Request form templates</h2>
        <AppTemplateInstaller departments={[]} department={{ id, name: department.name }}
          installations={appTemplateInstallations(actor).filter((item) => item.domainId === id)} canInstall={canInstallForms} />
      </section>}
    </div>
  </Shell>;
}
