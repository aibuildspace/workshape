import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { DbtConfigEditor } from "@/components/dbt-config-editor";
import { tableConfig } from "@/lib/dbt-config";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { currentWebSession } from "@/lib/web-auth";

export default async function AdminTablesPage() {
  const session = await currentWebSession();
  if (!session) redirect("/login");
  if (session.impersonating || session.signedIn.role !== "function_owner") notFound();
  return <Shell actor={session.signedIn} section="admin">
    <div className="admin-table-heading"><div><Link className="text-link" href="/admin">← Administration</Link>
      <h1>Table configuration</h1><p className="muted">Edit the local dbt schema and run data tests. Ask Workshape uses saved table and column descriptions to explain what the data represents.</p></div>
      <div className="button-group">
        <Link className="button button-secondary" href="/admin/permissions">Table permissions</Link>
        <Link className="button button-secondary" href="/tables">Open tables</Link>
      </div></div>
    <DbtConfigEditor initial={tableConfig(session.signedIn)} aiAvailable={aiProviderAvailable()} />
  </Shell>;
}
