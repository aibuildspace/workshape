import { mapDirectory } from "@/lib/process-landscape";
import { defaultAiModel } from "@/lib/ai-model-routing";
import { notFound } from "next/navigation";
import { MapWorkspace } from "@/components/map-workspace";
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
  try { detail = mapId === "new" ? newDepartmentMap(actor, id, "editor") : readDepartmentMap(actor, id, mapId, "editor"); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const step = typeof context.step === "string" ? context.step : undefined;
  const initialStep = step ? detail.map?.steps.find((item) => item.id === step)?.id ?? null : undefined;
  return <Shell actor={actor} section="maps">
    <MapWorkspace key={`${mapId}:${id}:${initialStep ?? ""}`} actorId={actor.id} firstName={actor.name.trim().split(/\s+/)[0]} directory={mapDirectory(actor)}
      model={aiProviderAvailable() ? defaultAiModel() : null} editor={{ domainId: id, initial: detail, initialStep,
        backHref: departmentBackHref(id, "processes", context), backLabel: departmentBackLabel(context, detail.department.name) }} />
  </Shell>;
}
