import Form from "next/form";
import Link from "next/link";

export function DepartmentSearchForm({ action, label, placeholder, query, clearHref, filters, compact = false }: {
  action: string;
  label: string;
  placeholder: string;
  query: string;
  clearHref: string;
  filters?: Record<string, string | undefined>;
  compact?: boolean;
}) {
  return <Form action={action} role="search" aria-label={label} className={`department-search${compact ? " department-search-compact" : ""}`}>
    {filters && Object.entries(filters).map(([name, value]) =>
      value && <input key={name} type="hidden" name={name} value={value} />)}
    <div>
      <input key={query} type="search" name="q" aria-label={label} defaultValue={query} maxLength={100}
        placeholder={placeholder} />
      {compact ? <button type="submit" className="department-search-submit" aria-label="Search" title="Search">
        <span aria-hidden="true" />
      </button> : <button className="button button-secondary" type="submit">Search</button>}
      {query && <Link className="text-link" href={clearHref}>Clear</Link>}
    </div>
  </Form>;
}
