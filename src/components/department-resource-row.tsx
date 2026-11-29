import Link from "next/link";
import type { ReactNode } from "react";

export function DepartmentResourceRow({ name, href, action = "Open", description, status, children, secondary }: {
  name: string;
  href?: string;
  action?: string;
  description?: string;
  status?: { label: string; tone: "ready" | "draft"; note?: string };
  children?: ReactNode;
  secondary?: { label: string; href: string };
}) {
  return <li className="department-resource-row">
    <div>
      {href ? <Link className="text-link department-resource-title" href={href} aria-label={`${action} ${name}`}>
        {name}
      </Link> : <strong>{name}</strong>}
      {description && <p className="department-resource-description">{description}</p>}
      {status && <div className="department-resource-meta">
        <span className="department-resource-status" data-tone={status.tone}>{status.label}</span>
        {status.note && <span>{status.note}</span>}
      </div>}
      {children}
    </div>
    {secondary && <details className="department-resource-menu">
      <summary>More<span className="sr-only"> actions for {name}</span></summary>
      <Link className="text-link" href={secondary.href}>{secondary.label}</Link>
    </details>}
  </li>;
}
