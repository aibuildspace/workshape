import Link from "next/link";
import type { ReactNode } from "react";

export function DepartmentResourceRow({ name, icon, href, action = "Open", description, status, children, secondary }: {
  name: string;
  icon?: ReactNode;
  href?: string;
  action?: string;
  description?: string;
  status?: { label: string; tone: "ready" | "draft"; note?: string };
  children?: ReactNode;
  secondary?: { label: string; href: string };
}) {
  return <li className="department-resource-row">
    {icon}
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
    {secondary && <Link className="button button-secondary department-resource-action" href={secondary.href}
      aria-label={`${secondary.label} for ${name}`}>{secondary.label}</Link>}
    {href && !secondary && <span className="department-resource-arrow" aria-hidden="true">→</span>}
  </li>;
}
