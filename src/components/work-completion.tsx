"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

export type CompletionLink = { href: string; label: string };

export function WorkCompletion({ title, detail, back, focus = false }: {
  title: string; detail?: string; back?: CompletionLink; focus?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => { if (focus) ref.current?.focus(); }, [focus, title, detail]);
  return <section className="work-completion" aria-label={title} ref={ref} tabIndex={focus ? -1 : undefined}>
    <div role="status"><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
    {back && <Link className="button button-primary" href={back.href}>{back.label}</Link>}
  </section>;
}
