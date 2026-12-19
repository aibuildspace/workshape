import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ResourceAccess } from "@/components/resource-access";
import { Shell } from "@/components/shell";
import { TablePermissions } from "@/components/table-permissions";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { tablePermissions } from "@/lib/dbt-config";
import { departmentSettingsHref } from "@/lib/department-navigation";
import { resourcePermissions } from "@/lib/resource-permissions";
import { currentWebSession } from "@/lib/web-auth";
import { domainSettings, listAccounts, listManagedDomains, WorkflowError } from "@/lib/workflow";

export default async function PermissionsPage({ searchParams }: PageProps<"/admin/permissions">) {
  const session = await currentWebSession();
  if (!session) redirect("/login");
  const actor = session.actor;
  const workspaceOwner = session.signedIn.role === "function_owner" && !session.impersonating;
  const departments = listManagedDomains(actor).map(({ id, name }) => ({ id, name }));
  if (!workspaceOwner && !departments.length) notFound();

  const query = await searchParams;
  const view = query.view === "resources" ? "resources" :
    workspaceOwner && query.view !== "departments" ? "tables" : "departments";
  const model = typeof query.model === "string" ? query.model : undefined;
  let permissions;
  let tableError;
  let resourceReview = null;
  if (view === "tables") {
    try { permissions = tablePermissions(actor, model); }
    catch (error) {
      if (!(error instanceof WorkflowError)) throw error;
      tableError = error.message;
    }
  }
  if (view === "resources") {
    const department = typeof query.department === "string" ? query.department : departments[0]?.id;
    const person = typeof query.person === "string" ? query.person : undefined;
    if (department) {
      try { resourceReview = resourcePermissions(actor, department, person); }
      catch (error) {
        if (error instanceof WorkflowError && error.status === 404) notFound();
        throw error;
      }
    }
  }

  return <Shell actor={actor} section="permissions">
    <header className="workspace-heading permissions-heading">
      <div><h1>Permissions</h1><p>{workspaceOwner ? "Review table and resource access, and manage department membership." : "Review resource access and manage membership in your departments."}</p></div>
      {workspaceOwner && <Link className="button button-secondary" href="/accounts">Manage accounts</Link>}
    </header>
    <nav className="workspace-views permissions-nav" aria-label="Permission areas">
      {workspaceOwner && <Link href="/admin/permissions" aria-current={view === "tables" ? "page" : undefined}>Table policies</Link>}
      <Link href="/admin/permissions?view=departments" aria-current={view === "departments" ? "page" : undefined}>Department access</Link>
      <Link href="/admin/permissions?view=resources" aria-current={view === "resources" ? "page" : undefined}>Resource access</Link>
    </nav>
    {view === "tables" && permissions && <TablePermissions key={permissions.selected?.model} initial={permissions}
      people={listAccounts(actor).map(({ id, name, role }) => ({ id, name, role }))} aiAvailable={aiProviderAvailable()} />}
    {tableError && <p className="notice error" role="alert">{tableError} <Link className="text-link" href="/admin/tables">Open table configuration</Link></p>}
    {view === "resources" && <ResourceAccess departments={departments} review={resourceReview} />}
    {view === "departments" && <section className="panel content-panel" aria-labelledby="department-access-heading">
      <h2 id="department-access-heading">Department membership</h2>
      <p className="muted">Membership governs access to shared department resources. Case access follows recorded participants and active review delegations.</p>
      {departments.length ? <ul className="admin-permission-list">{departments.map((department) => {
        const { members } = domainSettings(actor, department.id);
        return <li key={department.id} id={`department-${department.id}`}>
          <span><strong>{department.name}</strong><small>{members.length} {members.length === 1 ? "member" : "members"}</small></span>
          <div className="permission-department-actions">
            <Link className="text-link" href={`/admin/permissions?view=resources&department=${department.id}`} aria-label={`Review resource access in ${department.name}`}>Review access</Link>
            <Link className="text-link" href={departmentSettingsHref(department.id, "members")} aria-label={`Manage members of ${department.name}`}>Manage members <span aria-hidden="true">→</span></Link>
          </div>
        </li>;
      })}</ul> : <p className="permissions-empty muted">No departments yet. <Link className="text-link" href="/modules">Open departments</Link></p>}
    </section>}
  </Shell>;
}
