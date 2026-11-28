"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";

export type HomeApp = { id: string; name: string; purpose: string; ownerName: string;
  version: number; canEdit: boolean };

export function HomeApps({ apps, canCreate, canSubmit, emptyState }: {
  apps: HomeApp[]; canCreate: boolean; canSubmit: boolean; emptyState?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const action = canSubmit ? "Start request" : "View form";
  const search = query.trim().toLocaleLowerCase();
  const visible = search ? apps.filter((app) =>
    `${app.name} ${app.purpose} ${app.ownerName}`.toLocaleLowerCase().includes(search)) : apps;
  return <section className="home-apps" aria-labelledby="home-apps-title">
    <div className="home-panel-heading"><h2 id="home-apps-title">Your apps</h2>
      {canCreate && <Link className="button button-secondary" href="/processes/new">New app</Link>}</div>
    {apps.length > 0 && <div className="home-app-search">
      <label className="sr-only" htmlFor="home-app-query">Search apps</label>
      <input ref={searchInput} id="home-app-query" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        placeholder="Search apps by name or purpose" autoComplete="off" />
      <p className="sr-only" role="status">{visible.length} {visible.length === 1 ? "app" : "apps"} found</p>
    </div>}
    {visible.length ? <ul className="home-app-list">{visible.map((app) => <li key={app.id} className="home-app-row">
      <Link className="home-app-open" href={`/processes/${app.id}/request?from=home`}
        aria-label={`${action} for ${app.name}`}>
        <span className="home-app-icon" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</span>
        <span className="home-app-copy"><strong>{app.name}</strong><span>{app.purpose}</span>
          <small>{app.ownerName} · Version {app.version}</small></span>
        <span className="home-app-open-label">{action}<span aria-hidden="true"> →</span></span>
      </Link>
      {app.canEdit && <Link className="home-app-edit" href={`/processes/${app.id}/edit`}>
        Edit<span className="sr-only"> {app.name}</span></Link>}
    </li>)}</ul> : apps.length ? <div className="home-empty">
      <h3>No results</h3>
      <button className="button button-secondary" type="button" onClick={() => {
        setQuery("");
        searchInput.current?.focus();
      }}>Clear search</button>
    </div> : emptyState || <div className="home-empty">
      <h3>No published apps yet</h3>
      <p>Request forms appear here after an HR owner publishes them.</p>
    </div>}
    <Link className="home-browse-apps" href="/processes">Browse all apps <span aria-hidden="true">→</span></Link>
  </section>;
}
