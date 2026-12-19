import { notFound } from "next/navigation";
import { RunSetup } from "@/components/map-runs";
import { Shell } from "@/components/shell";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { runSetup } from "@/lib/map-runs";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export default async function Setup({ params }: PageProps<"/maps/[mapId]/runs">) {
  const actor = await requireActor();
  const { mapId } = await params;
  let setup;
  try { setup = runSetup(actor, mapId); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  return <Shell actor={actor} section="maps">
    <RunSetup key={mapId + setup.revision} data={setup} ai={aiProviderAvailable()} />
  </Shell>;
}
