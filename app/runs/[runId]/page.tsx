import { notFound } from "next/navigation";
import { RunDetail } from "@/components/map-runs";
import { Shell } from "@/components/shell";
import { readMapRun } from "@/lib/map-runs";
import { requireActor } from "@/lib/web-auth";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";

export default async function Run({ params, searchParams }: PageProps<"/runs/[runId]">) {
  const actor = await requireActor();
  const { runId } = await params;
  const back = workReturn(await searchParams);
  let detail;
  try { detail = readMapRun(actor, runId); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  return <Shell actor={actor} section="work">
    <RunDetail key={runId + detail.sequence} actorId={actor.id} data={detail}
      back={back && { href: back.href, label: back.label }} />
  </Shell>;
}
