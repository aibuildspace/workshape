"use client";

import Link from "next/link";
import { useState } from "react";

export type HomeApp = { id: string; name: string; purpose: string; ownerName: string;
  version: number; canEdit: boolean };

export function HomeApps({ apps, canCreate }: {
  apps: HomeApp[]; canCreate: boolean;
}) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const visible = search ? apps.filter((app) =>
    `${app.name} ${app.purpose} ${app.ownerName}`.toLocaleLowerCase().includes(search)) : apps;
  return <section className="home-apps" aria-labelledby="home-apps-title">
    <div className="home-panel-heading"><div><p className="home-eyebrow">Explore</p><h2 id="home-apps-title">Your apps</h2></div>
      <span className="home-app-count">{apps.length}</span></div>
    {apps.length > 0 && <div className="home-app-search">
      <label className="sr-only" htmlFor="home-app-query">Search apps</label>
      <input id="home-app-query" type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        placeholder="Search apps by name or purpose" autoComplete="off" />
      <p className="sr-only" role="status">{visible.length} {visible.length === 1 ? "app" : "apps"} found</p>
    </div>}
    {visible.length ? <ul className="home-app-list">{visible.map((app) => <li key={app.id} className="home-app-row">
      <Link className="home-app-open" href={`/processes/${app.id}/request?from=home`}
        aria-label={`View ${app.name} form`}>
        <span className="home-app-icon" aria-hidden="true">{app.name.slice(0, 1).toUpperCase()}</span>
        <span className="home-app-copy"><strong>{app.name}</strong><span>{app.purpose}</span>
          <small>{app.ownerName} · Version {app.version}</small></span>
        <span className="home-app-open-label">View form<span aria-hidden="true"> →</span></span>
      </Link>
      {app.canEdit && <Link className="home-app-edit" href={`/processes/${app.id}/edit`}>
        Edit<span className="sr-only"> {app.name}</span></Link>}
    </li>)}</ul> : <div className="home-empty"><h3>{apps.length ? "No apps match your search" : "No published apps yet"}</h3>
      <p>{apps.length ? "Try a different name or keyword." : canCreate ?
        "Create and publish an app to make it available here." : "Published apps will appear here when they are ready."}</p>
      {apps.length ? <button className="button button-secondary" type="button" onClick={() => setQuery("")}>Clear search</button> :
        canCreate && <Link className="button button-primary" href="/processes/new">Create app</Link>}
    </div>}
    <Link className="home-browse-apps" href="/processes">Browse all apps <span aria-hidden="true">→</span></Link>
  </section>;
}
