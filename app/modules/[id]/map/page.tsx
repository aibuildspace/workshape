import { notFound, redirect } from "next/navigation";
import { departmentBackHref, withDepartmentContext } from "@/lib/department-navigation";
import { listDepartmentMaps } from "@/lib/department-process-maps";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export default async function LegacyDepartmentMapPage({ params, searchParams }: PageProps<"/modules/[id]/map">) {
  const actor = await requireActor();
  const { id } = await params;
  let previous;
  try { previous = listDepartmentMaps(actor, id).find((map) => map.id === id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const context = await searchParams;
  redirect(previous ? withDepartmentContext(`/modules/${id}/maps/${previous.id}`, context) :
    departmentBackHref(id, "processes", context));
}
