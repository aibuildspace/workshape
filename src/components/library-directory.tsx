import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { type ReactNode } from "react";
import { catalogSearch } from "@/lib/department-navigation";
import { withToolContext } from "@/lib/tool-navigation";
import { CatalogSearch } from "./catalog-search";

export type LibraryItem = {
  id: string; name: string; description: string; href?: string; icon: LucideIcon;
  department?: { id: string; name: string }; searchTerms?: string[]; related?: ReactNode;
};

export function LibraryDirectory({ kind, items, query }: {
  kind: "tools" | "objects"; items: LibraryItem[]; query: string;
}) {
  const tools = kind === "tools";
  const shared = tools ? "Shared tools" : "Shared objects";
  const matches = catalogSearch(query);
  const results = items.filter((item) => matches(item.name, item.description, item.department?.name ?? shared, ...(item.searchTerms ?? [])))
    .sort((first, second) => first.name.localeCompare(second.name));
  const groups = new Map<string, { name: string; items: LibraryItem[] }>();
  for (const item of results) {
    const id = item.department?.id ?? "shared";
    if (!groups.has(id)) groups.set(id, { name: item.department?.name ?? shared, items: [] });
    groups.get(id)!.items.push(item);
  }
  const ordered = [...groups].sort(([first, a], [second, b]) =>
    first === "shared" ? -1 : second === "shared" ? 1 : a.name.localeCompare(b.name));
  return <div className="tool-directory">
    <div className="tool-directory-search">
      <CatalogSearch action={`/${kind}`} label={`Search ${kind}`} query={query} clearHref={`/${kind}`}
        placeholder={tools ? "Search by tool, task, or department" : "Search by object, record, or department"} />
      <p className="muted" role="status">{results.length} {results.length === 1 ? kind.slice(0, -1) : kind}{query && " found"}</p>
    </div>
    {ordered.map(([id, group]) => <section key={id} className="tool-directory-group" aria-labelledby={`library-${id}`}>
      <h2 id={`library-${id}`}>{group.name}</h2>
      <ul className="request-form-grid">{group.items.map(({ id, name, department, icon: Icon, description, href, related }) => {
        const content = <><Icon className="catalog-symbol" aria-hidden="true" /><div><h3>{name}</h3><p>{description}</p></div></>;
        return <li key={id} className="panel tool-directory-card">
          {href ? <Link className="tool-directory-link" href={tools ? withToolContext(href, { toolQuery: query }) : href}
            aria-label={department ? `${name} in ${department.name}` : name}>
            {content}<ChevronRight size={16} aria-hidden="true" />
          </Link> : <div className="tool-directory-link">{content}</div>}
          {related && <div className="tool-directory-related">{related}</div>}
        </li>;
      })}</ul>
    </section>)}
    {!results.length && <section className="panel process-register-empty">
      <h2>{query ? `No matching ${kind}` : `No ${kind} available yet`}</h2>
      <p>{query ? "Try another name or department." : "Items will appear when they’re available to your account."}</p>
      {query && <Link className="text-link" href={`/${kind}`}>Show all {kind}</Link>}
    </section>}
  </div>;
}
