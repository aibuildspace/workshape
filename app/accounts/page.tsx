import { RecordRow } from "@/components/record-row";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountForm } from "@/components/account-form";
import { Shell } from "@/components/shell";
import { displayAccountEmail } from "@/lib/account-display";
import { roleLabel } from "@/lib/accounts";
import { processTitle } from "@/lib/process";
import { requireActor } from "@/lib/web-auth";
import { listAccounts, listEditableProcesses } from "@/lib/workflow";

export default async function AccountsPage() {
  const actor = await requireActor();
  if (actor.role !== "function_owner") notFound();
  const accounts = listAccounts(actor);
  const processes = listEditableProcesses(actor);
  const managers = accounts.filter((account) => account.role === "manager");
  const byId = new Map(accounts.map((account) => [account.id, account.name]));
  return <Shell actor={actor} section="accounts">
    <header className="workspace-heading"><h1>Accounts</h1></header>
    <div className="accounts-grid">
      <section className="panel content-panel" aria-label="Existing accounts">
        <h2>People</h2>
        <div className="case-table-scroll" role="region" aria-label="People and manager assignments" tabIndex={0}><table className="case-table account-table">
          <caption className="sr-only">People and manager assignments</caption>
          <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Manager</th></tr></thead>
          <tbody>{accounts.map((account) => {
            const email = displayAccountEmail(account.email);
            return <RecordRow key={account.id}>
              <td><Link data-row-action className="text-link" prefetch={false} href={`/objects/employees?person=${account.id}`}>{account.name}</Link>{email && <small className="row-compact-meta">{email}</small>}
                <small className="row-compact-meta">{roleLabel[account.role]}</small></td>
              <td>{email ?? "—"}</td><td>{roleLabel[account.role]}</td>
              <td>{account.managerId ? byId.get(account.managerId) ?? "Unknown" : "—"}</td>
            </RecordRow>;
          })}</tbody>
        </table></div>
      </section>
      <details className="panel content-panel account-create">
        <summary>Add an account</summary>
        <AccountForm managers={managers} />
      </details>
    </div>
    <section className="panel account-ownership" aria-labelledby="account-ownership-title">
      <div className="section-heading"><div><h2 id="account-ownership-title">App ownership</h2>
        <p className="muted">Manage ownership in the app editor.</p></div></div>
      {processes.length ? <div className="case-table-scroll"><table className="case-table ownership-table">
          <caption className="sr-only">Apps and their current owners</caption>
          <thead><tr><th scope="col">App</th><th scope="col">Owner</th><th scope="col">Publication</th></tr></thead>
          <tbody>{processes.map((process) => <RecordRow key={process.id}>
            <td><Link data-row-action className="text-link" href={`/processes/${process.id}/edit`}>{processTitle(process.name)}</Link></td>
            <td>{process.ownerName}<small className="row-compact-meta">{process.version ? `Version ${process.version}` : "Draft"}</small></td>
            <td>{process.version ? `Version ${process.version}` : "Draft"}</td>
          </RecordRow>)}</tbody>
        </table></div> : <p className="account-ownership-empty muted">No apps have been created yet.</p>}
    </section>
  </Shell>;
}
