import { AiHome } from "@/components/ai-sidebar";
import { Shell } from "@/components/shell";
import { requireActor } from "@/lib/web-auth";

export default async function HomePage() {
  const actor = await requireActor();
  return <Shell actor={actor} section="home"><AiHome /></Shell>;
}
