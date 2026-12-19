"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { TeamChange, TeamFilters } from "./team-controls";
import { saveOperationsChange } from "../../app/team/[id]/actions";
import { catalogSearch } from "@/lib/department-navigation";
import type { operationsWorkspace, ResourceOperation } from "@/lib/operations-tools";
import { serviceTypes, serviceUrgencies } from "@/lib/process";
import { deskDestination, deskQueues, type readDeskFilters } from "@/lib/team-views";
import { withWorkOrigin } from "@/lib/work-navigation";

type Workspace = ReturnType<typeof operationsWorkspace>;
type Desk = Extract<Workspace, { toolId: "service-desk" }>;
type Assets = Extract<Workspace, { toolId: "asset-register" }>;
type Suppliers = Extract<Workspace, { toolId: "supplier-directory" }>;
type Asset = Assets["assets"][number];
type Supplier = Suppliers["suppliers"][number];
const shortDate = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeZone: "UTC" });
const timestamp = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });

type DeskFilters = ReturnType<typeof readDeskFilters>;

function ServiceDesk({ detail, filters }: { detail: Desk; filters: DeskFilters }) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState(filters.queue);
  const [type, setType] = useState(filters.type);
  const [urgency, setUrgency] = useState(filters.urgency);
  const { origin } = deskDestination(detail.domain.id, { queue: view, type, urgency });
  const matches = catalogSearch(query);
  const visible = detail.cases.filter((item) => {
    const finished = item.status === "resolved" || item.status === "closed";
    return (view === "open" ? !finished : view === "assigned" ? item.needsAction :
      view === "mine" ? item.isRequester : view === "waiting" ? item.status === "needs_information" : finished) &&
      (!type || type === item.type) && (!urgency || urgency === item.urgency) &&
      matches(item.summary, item.requesterName, item.assignedName ?? "", item.label);
  });
  return <section className="team-workspace team-register" aria-labelledby="desk-title">
    <div className="team-action-toolbar">
      <div><h2 id="desk-title">Your cases <span className="team-count">{visible.length}</span></h2>
        <p className="muted">Only cases you submitted or handle appear here. Highest urgency first.</p></div>
      {detail.intake && <Link className="button button-primary" href={`${detail.intake}?from=desk`}>New incident or request</Link>}
    </div>
    {detail.setup && <p className="notice">{detail.setup.message} {detail.setup.href &&
      <Link className="text-link" href={detail.setup.href}>{detail.setup.label}</Link>}</p>}
    <div>
      <div className="team-action-toolbar desk-filters">
        <input type="search" aria-label="Search cases" placeholder="Search summary, person or status" value={query}
          maxLength={100} onChange={(event) => setQuery(event.target.value)} />
        <select aria-label="Case type" value={type} onChange={(event) => setType(event.target.value)}>
          <option value="">All types</option>{serviceTypes.map((option) => <option key={option}>{option}</option>)}
        </select>
        <select aria-label="Urgency" value={urgency} onChange={(event) => setUrgency(event.target.value)}>
          <option value="">All urgencies</option>{serviceUrgencies.map((option) => <option key={option}>{option}</option>)}
        </select>
      </div>
      <TeamFilters selected={view} onSelect={setView} labels={deskQueues} />
      {visible.length ? <ul className="panel desk-list">{visible.map((item) =>
        <li key={item.id}><Link href={withWorkOrigin(`/cases/${item.id}`, origin)}>
          <span className="team-status" data-overdue={item.urgency === "Critical" || item.urgency === "High"}>{item.urgency}</span>
          <span><strong>{item.summary}</strong><small>{item.type} · {item.requesterName} · {timestamp.format(new Date(item.updatedAt))}</small></span>
          <span>{item.label}{item.assignedName && <small>{item.needsAction ? "Your turn" : `With ${item.assignedName}`}</small>}</span>
          <span aria-hidden="true">→</span>
        </Link></li>)}</ul> :
        <p className="muted team-list-empty">{detail.cases.length ? "No cases match these filters." : "You have no cases in this department yet."}</p>}
    </div>
  </section>;
}

const labels = {
  register: "Register asset", issue: "Issue asset", return: "Record return", retire: "Retire asset",
  "edit-asset": "Edit asset", "restore-asset": "Restore asset", "add-supplier": "Add supplier", "edit-supplier": "Edit supplier",
  review: "Record review", archive: "Archive supplier", "restore-supplier": "Restore supplier",
} satisfies Record<ResourceOperation, string>;

type ChangeProps = { domainId: string; onSaved: (message: string) => void };
function Change({ domainId, onSaved, item, operation, children }: ChangeProps & {
  item?: Asset | Supplier; operation: ResourceOperation; children?: ReactNode;
}) {
  return <TeamChange label={labels[operation]} create={!item} save={(input) => saveOperationsChange(domainId, input)}
    fields={{ operation, ...(item && { id: item.id, expectedRevision: item.revision }) }}
    onSaved={(values) => onSaved(`Saved changes to “${item?.name ?? values.name}”.`)}>
    {!item && <p className="muted">Department members can read these details and the change history.</p>}
    {children ?? <Reason label={operation === "return" ? "Return condition" : "Reason for change"} />}
  </TeamChange>;
}

function Reason({ label }: { label: string }) {
  return <label>{label}<textarea name="reason" minLength={2} maxLength={500} required /></label>;
}

function AssetFields({ item }: { item?: Asset }) {
  return <>
    {!item && <label>Asset tag<input name="tag" maxLength={48} required /></label>}
    <label>Asset name<input name="name" defaultValue={item?.name} minLength={2} maxLength={120} required /></label>
    <label>Home location<input name="location" defaultValue={item?.location} maxLength={120} required /></label>
  </>;
}

function SupplierFields({ item }: { item?: Supplier }) {
  return <>
    {!item && <label>Supplier name<input name="name" minLength={2} maxLength={120} required /></label>}
    <label>Category<input name="category" defaultValue={item?.category} maxLength={80} required /></label>
    <label>Business contact<input name="contact" placeholder="Name, email or phone" defaultValue={item?.contact}
      minLength={2} maxLength={160} required /></label>
    {!item && <label>Review date<input name="reviewDate" type="date" required /></label>}
  </>;
}

function AssetControls({ item, detail, onSaved }: { item: Asset; detail: Assets; onSaved: ChangeProps["onSaved"] }) {
  const props = { item, domainId: detail.domain.id, onSaved };
  if (item.status === "retired") return <Change {...props} operation="restore-asset" />;
  return <>
    {item.status === "issued" ? <Change {...props} operation="return" /> : <>
      {detail.people.length ? <Change {...props} operation="issue">
        <label>Issue to<select name="holderId" required defaultValue=""><option value="">Choose a department member</option>
          {detail.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label>Return due<input name="dueDate" type="date" required min={detail.today} /></label>
      </Change> : <p className="muted">Add a department member to issue equipment.</p>}
      <Change {...props} operation="retire" />
    </>}
    <Change {...props} operation="edit-asset"><AssetFields item={item} /></Change>
  </>;
}

function SupplierControls({ item, ...props }: ChangeProps & { item: Supplier }) {
  if (item.status === "archived") return <Change {...props} item={item} operation="restore-supplier" />;
  return <>
    <Change {...props} item={item} operation="review">
      <Reason label="Review outcome" />
      <label>Next review date<input type="date" name="reviewDate" required /></label>
    </Change>
    <Change {...props} item={item} operation="edit-supplier"><SupplierFields item={item} /></Change>
    <Change {...props} item={item} operation="archive" />
  </>;
}

function RecordHistory({ events }: { events: Asset["events"] }) {
  return <details className="team-history">
    <summary>History · {events.length}</summary>
    <ol>{events.map((event, index) => <li key={index}><strong>{event.kind}</strong>
      <small>{event.actor} · {timestamp.format(new Date(event.at))}</small><p>{event.note}</p></li>)}</ol>
  </details>;
}

const assetViews = { current: "Current", available: "Available", issued: "On loan", due: "Overdue", retired: "Retired" };
const supplierViews = { active: "Active", due: "Review due", archived: "Archived" };
function Resources({ detail }: { detail: Assets | Suppliers }) {
  const assets = detail.toolId === "asset-register";
  const title = assets ? "Assets" : "Suppliers";
  const initial = assets ? "current" : "active";
  const [view, setView] = useState<string>(initial);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const matches = catalogSearch(query);
  const records = assets ? detail.assets : detail.suppliers;
  const due = (row: Asset | Supplier) => "tag" in row ? !!row.dueDate && row.dueDate < detail.today :
    row.status === "active" && row.reviewDate <= detail.today;
  const visible = records.filter((row) => ("tag" in row ? matches(row.name, row.tag, row.location, row.holder ?? "") :
    matches(row.name, row.category, row.contact)) && (view === "due" ? due(row) :
    view === "current" ? row.status !== "retired" : view === row.status));
  const create = { domainId: detail.domain.id, onSaved: (text: string) => {
    setMessage(text); setView(initial); setQuery("");
  } };
  return <div className="team-workspace team-register">
    {detail.domain.canManage && (assets ? <Change {...create} operation="register"><AssetFields /></Change> :
      <Change {...create} operation="add-supplier"><SupplierFields /></Change>)}
    <section aria-labelledby="resource-heading">
      <div className="team-action-toolbar">
        <h2 id="resource-heading">{title} <span className="team-count">{visible.length}</span></h2>
        <input type="search" aria-label={`Search ${title.toLowerCase()}`} value={query} maxLength={100}
          placeholder={assets ? "Search tag, name, location or holder" : "Search name, category or contact"}
          onChange={(event) => { setQuery(event.target.value); setMessage(""); }} />
      </div>
      <TeamFilters selected={view} onSelect={(value) => { setView(value); setMessage(""); }} labels={assets ? assetViews : supplierViews} />
      {message && <p className="notice" role="status">{message}</p>}
      {visible.length ? <div className="team-items">{visible.map((item) =>
        <article className="panel content-panel team-item register-card" key={`${item.id}:${item.revision}`}>
          <div className="team-item-head"><h3>{item.name}</h3>
            <span className="team-status" data-overdue={due(item)}>{"tag" in item ?
              due(item) ? "Overdue" : assetViews[item.status] : due(item) ? "Review due" : supplierViews[item.status]}</span>
          </div>
          {"tag" in item ? <>
            <p>{item.tag} · {item.location}</p>
            {item.dueDate && <p>{item.holder} · Due {shortDate.format(new Date(item.dueDate))}</p>}
          </> : <>
            <p>{item.category} · {item.contact}</p>
            <p className="muted">Review date · {shortDate.format(new Date(item.reviewDate))}</p>
          </>}
          <RecordHistory events={item.events} />
          {detail.domain.canManage && <div className="register-controls">
            {"tag" in item ? assets && <AssetControls item={item} detail={detail} onSaved={setMessage} /> :
              <SupplierControls item={item} domainId={detail.domain.id} onSaved={setMessage} />}
          </div>}
        </article>)}</div> :
        <p className="muted team-list-empty">{records.length ? "No matches in this view." :
          `No ${title.toLowerCase()} yet. ${detail.domain.canManage ? "" : "A department administrator can add them."}`}</p>}
    </section>
  </div>;
}

export function OperationsWorkspace({ detail, filters }: { detail: Workspace; filters: DeskFilters }) {
  return detail.toolId === "service-desk" ? <ServiceDesk detail={detail} filters={filters} /> : <Resources detail={detail} />;
}
