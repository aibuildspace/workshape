import Link from "next/link";
import { notFound } from "next/navigation";
import { AccountForm } from "@/components/account-form";
import { Shell } from "@/components/shell";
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
          <tbody>{accounts.map((account) => <tr key={account.id}>
            <td><strong>{account.name}</strong><small className="row-compact-meta">{account.email}</small>
              <small className="row-compact-meta">{roleLabel[account.role]}</small></td>
            <td>{account.email}</td><td>{roleLabel[account.role]}</td>
            <td>{account.managerId ? byId.get(account.managerId) ?? "Unknown" : "—"}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <details className="panel content-panel account-create">
        <summary>Add an account</summary>
        <AccountForm managers={managers} />
      </details>
    </div>
    <section className="panel account-ownership" aria-labelledby="account-ownership-title">
      <div className="section-heading"><div><h2 id="account-ownership-title">Process ownership</h2>
        <p className="muted">Manage ownership in the process editor.</p></div></div>
      {processes.length ? <div className="case-table-scroll"><table className="case-table ownership-table">
          <caption className="sr-only">Processes and their current owners</caption>
          <thead><tr><th scope="col">Process</th><th scope="col">Owner</th><th scope="col">Publication</th></tr></thead>
          <tbody>{processes.map((process) => <tr key={process.id}>
            <td><Link className="text-link" href={`/processes/${process.id}/edit`}>{processTitle(process.name)}</Link></td>
            <td>{process.ownerName}<small className="row-compact-meta">{process.version ? `Version ${process.version}` : "Draft"}</small></td>
            <td>{process.version ? `Version ${process.version}` : "Draft"}</td>
          </tr>)}</tbody>
        </table></div> : <p className="account-ownership-empty muted">No processes have been created yet.</p>}
    </section>
  </Shell>;
}
