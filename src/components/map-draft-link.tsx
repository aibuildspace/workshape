"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

type MapBrief = { description: string; files: readonly File[]; domainId?: string; mapId?: string };

// A single navigation within this tab. Neither the prompt nor files belong in
// the URL or browser storage. Reloading the URL must never repeat an AI call.
let pending: { id: string; actorId: string; brief: MapBrief } | undefined;

function mapPath(brief: MapBrief) {
  return brief.mapId ? `/modules/${brief.domainId}/maps/${brief.mapId}` : "/maps";
}

export function prepareMapBrief(actorId: string, brief: MapBrief) {
  const id = crypto.randomUUID();
  pending = { id, actorId, brief };
  return `${mapPath(brief)}?compose=${id}`;
}

export function takeMapBrief(id: string, actorId: string) {
  if (pending?.id !== id) return;
  const handoff = pending;
  pending = undefined;
  if (handoff.actorId === actorId) return handoff.brief;
}

export function MapDraftLink({ actorId, brief, children }: {
  actorId: string; brief: MapBrief; children: ReactNode;
}) {
  const router = useRouter();
  return <Link href={mapPath(brief)} onNavigate={(event) => {
    if (!brief.description.trim() && !brief.files.length) return;
    event.preventDefault();
    router.push(prepareMapBrief(actorId, brief));
  }}>{children}</Link>;
}
