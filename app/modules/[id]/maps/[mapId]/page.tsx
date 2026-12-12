import Link from "next/link";
import { notFound } from "next/navigation";
import { DepartmentProcessMapEditor } from "@/components/department-process-map-editor";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { Shell } from "@/components/shell";
import { departmentBackHref, departmentBackLabel } from "@/lib/department-navigation";
import { newDepartmentMap, readDepartmentMap } from "@/lib/department-process-maps";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export default async function DepartmentMapPage({ params, searchParams }: PageProps<"/modules/[id]/maps/[mapId]">) {
  const actor = await requireActor();
  const { id, mapId } = await params;
  const context = await searchParams;
  let detail;
  try { detail = mapId === "new" ? newDepartmentMap(actor, id) : readDepartmentMap(actor, id, mapId); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  return <Shell actor={actor} section="modules">
    <div className="process-board-page-nav"><Link href={departmentBackHref(id, "processes", context)}>
      ← {departmentBackLabel(context, `${detail.department.name} process maps`)}</Link>
      <span>Process whiteboard</span></div>
    <DepartmentProcessMapEditor domainId={id} initial={detail} aiAvailable={aiProviderAvailable()} actorId={actor.id} />
  </Shell>;
}
