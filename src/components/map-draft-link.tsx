"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

type MapBrief = { description: string; files: readonly File[]; domainId?: string };

// A single navigation within this tab. Neither the prompt nor files belong in
// the URL or browser storage. Reloading the URL must never repeat an AI call.
let pending: { id: string; actorId: string; brief: MapBrief } | undefined;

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
  return <Link href="/maps" onNavigate={(event) => {
    if (!brief.description.trim() && !brief.files.length) return;
    event.preventDefault();
    const id = crypto.randomUUID();
    pending = { id, actorId, brief };
    router.push(`/maps?compose=${id}`);
  }}>{children}</Link>;
}
