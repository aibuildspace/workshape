import { ProcessLandscape } from "@/components/process-landscape";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { Shell } from "@/components/shell";
import { processLandscape } from "@/lib/process-landscape";
import { requireActor } from "@/lib/web-auth";

export default async function ProcessLandscapePage() {
  const actor = await requireActor();
  return <Shell actor={actor} section="landscape">
    <ProcessLandscape initial={processLandscape(actor)} aiAvailable={aiProviderAvailable()} />
  </Shell>;
}
