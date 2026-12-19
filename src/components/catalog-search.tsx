"use client";

import Link from "next/link";
import Form from "next/form";
import { Search, X } from "lucide-react";
import { useEffect, useRef } from "react";

type SearchProps = { label: string; placeholder: string; query: string; clearHref?: string };

export function useSearchShortcut(enabled = true) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!enabled) return;
    function focusSearch(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey ||
        event.isComposing || document.querySelector("dialog:modal, :popover-open")) return;
      if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
        event.target.closest("input, textarea, select, [role=textbox], .ai-sidebar"))) return;
      event.preventDefault();
      input.current?.select();
    }
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, [enabled]);
  return input;
}

export function SearchBox({ label, placeholder, query, clearHref }: SearchProps) {
  const input = useSearchShortcut();
  return <div className="catalog-search-box">
    <input key={query} ref={input} type="search" name="q" aria-label={label} aria-keyshortcuts="/"
      defaultValue={query} maxLength={100} placeholder={placeholder} />
    <button type="submit" aria-label="Search" title="Search"><Search size={16} /></button>
    {query && clearHref ? <Link href={clearHref} aria-label="Clear search" title="Clear search"><X size={15} /></Link>
      : <kbd aria-hidden="true">/</kbd>}
  </div>;
}

export function CatalogSearch({ action, filters, ...search }: SearchProps & {
  action: string; filters?: Record<string, string | undefined>;
}) {
  return <Form action={action} role="search" aria-label={search.label} className="catalog-search">
    {filters && Object.entries(filters).map(([name, value]) =>
      value && <input key={name} type="hidden" name={name} value={value} />)}
    <SearchBox {...search} />
  </Form>;
}
