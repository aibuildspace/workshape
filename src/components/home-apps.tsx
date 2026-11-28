"use client";

import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";

export type HomeApp = { id: string; name: string; purpose: string; ownerName: string;
  version: number; canEdit: boolean };

export function HomeApps({ apps, canSubmit, emptyState }: {
  apps: HomeApp[]; canSubmit: boolean; emptyState?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const search = query.trim().toLocaleLowerCase();
  const visible = search ? apps.filter((app) =>
    `${app.name} ${app.purpose} ${app.ownerName}`.toLocaleLowerCase().includes(search)) : apps;
  return <section className="panel home-apps" aria-labelledby="home-apps-title">
    <div className="home-panel-heading"><h2 id="home-apps-title">Request apps</h2>
      <Link className="text-link" href="/processes">Process register <span aria-hidden="true">→</span></Link></div>
    {apps.length > 0 && <div className="home-app-search">
      <label className="sr-only" htmlFor="home-app-query">Search apps</label>
      <input ref={searchInput} id="home-app-query" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        placeholder="Search request apps" autoComplete="off" />
      <p className="sr-only" role="status">{visible.length} {visible.length === 1 ? "app" : "apps"} found</p>
    </div>}
    {visible.length ? <ul className="home-app-list">{visible.map((app) => <li key={app.id} className="home-app-row">
      <div className="home-app-icon" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</div>
      <div className="home-app-copy"><h3>{app.name}</h3><p>{app.purpose}</p>
        <small>{app.ownerName} · Version {app.version}</small></div>
      <div className="home-app-actions">
        <Link className="button button-secondary" href={`/processes/${app.id}/request?from=home`}>
          {canSubmit ? "Start request" : "View form"}<span className="sr-only"> for {app.name}</span></Link>
        {app.canEdit && <Link className="button button-text" href={`/processes/${app.id}/edit`}>
          Edit<span className="sr-only"> {app.name}</span></Link>}
      </div>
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
  </section>;
}
