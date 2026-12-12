import { Shell } from "@/components/shell";
import { LocalTables } from "@/components/local-tables";
import { availableTables } from "@/lib/dbt-tables";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export default async function TablesPage() {
  const actor = await requireActor();
  let tables: ReturnType<typeof availableTables> = [];
  let error = "";
  try { tables = availableTables(actor); }
  catch (issue) { error = issue instanceof WorkflowError ? issue.message : "Tables are unavailable."; }
  return <Shell actor={actor} section="tables">
    {error ? <><header className="workspace-heading"><h1>Tables</h1></header>
      <p className="notice error" role="alert">{error}</p></> :
      <LocalTables key={actor.id} tables={tables} canManage={actor.role === "function_owner"} />}
  </Shell>;
}
