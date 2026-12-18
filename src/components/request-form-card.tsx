import Link from "next/link";
import { ArrowRight, FileText } from "lucide-react";
import type { statuses } from "@/lib/workflow";
import { Status } from "./case-display";

type FormLink = { href: string; label: string };

export function RequestFormCard({ name, purpose, primary, edit, note, open }: {
  name: string; purpose: string; primary?: FormLink; edit?: FormLink; note?: string;
  open?: { id: string; status: keyof typeof statuses };
}) {
  const needsInformation = open?.status === "needs_information";
  return <li className="panel request-catalog-card">
    <h3><FileText className="catalog-symbol" aria-hidden="true" />{name}</h3>
    {purpose && <p>{purpose}</p>}
    {note && <small className="muted">{note}</small>}
    {open && <div className="request-open-shortcut">
      <div><strong>Open request</strong><Status value={open.status} /></div>
      <Link className="text-link" href={`/cases/${open.id}?from=mine${needsInformation ? "#case-overview" : ""}`}
        aria-label={needsInformation ? `Add information to your request for ${name}` : `View your open request for ${name}`}>
        {needsInformation ? "Add information" : "View request"} <span aria-hidden="true">→</span></Link>
    </div>}
    {(primary || edit) && <div className="button-group">
      {primary && <Link className={`button ${open ? "button-secondary" : "button-primary"}`} href={primary.href}
        aria-label={`${primary.label} for ${name}`}>{primary.label} <ArrowRight size={14} aria-hidden="true" /></Link>}
      {edit && <Link className="button button-secondary" href={edit.href} aria-label={`${edit.label} for ${name}`}>{edit.label}</Link>}
    </div>}
  </li>;
}
