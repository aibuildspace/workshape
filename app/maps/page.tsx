import { assistantEnabled } from "@/lib/assistant-settings";
import { Shell } from "@/components/shell";
import { MapWorkspace } from "@/components/map-workspace";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { defaultAiModel } from "@/lib/ai-model-routing";
import { mapDirectory } from "@/lib/process-landscape";
import { requireActor } from "@/lib/web-auth";

export const metadata = { title: "Processes" };

export default async function MapsPage() {
  const actor = await requireActor();
  return <Shell actor={actor} section="maps">
    <MapWorkspace showChats={assistantEnabled()} actorId={actor.id} directory={mapDirectory(actor)}
      model={aiProviderAvailable() ? defaultAiModel() : null} />
  </Shell>;
}
