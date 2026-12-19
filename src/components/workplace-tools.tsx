"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { saveWorkplaceRecord } from "../../app/team/[id]/actions";
import { catalogSearch } from "@/lib/department-navigation";
import type { workplaceWorkspace, WorkplaceOperation } from "@/lib/workplace-tools";
import { TeamChange, TeamFilters } from "./team-controls";
import { ToolHandoff } from "./tool-handoff";

type Workspace = ReturnType<typeof workplaceWorkspace>;
type Schedule = Extract<Workspace, { workplace: "resource-bookings" }>;
type Inventory = Extract<Workspace, { workplace: "stock-control" }>;
type Knowledge = Extract<Workspace, { workplace: "knowledge-base" }>;
type Article = Knowledge["articles"][number];
type Version = NonNullable<Article["live"]>;
const date = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeZone: "UTC" });
const time = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });

type ChangeProps = { domainId: string; onSaved: (message: string) => void };
function Change({ domainId, onSaved, operation, target, label, submit, success, children }: ChangeProps & {
  operation: WorkplaceOperation; target?: { id: string; revision?: number }; label: string;
  submit?: string; success: string; children: ReactNode;
}) {
  return <TeamChange label={label} submitLabel={submit} create={!target} save={(input) => saveWorkplaceRecord(domainId, input)}
    fields={{ operation, ...(target && { id: target.id }), ...(target?.revision && { expectedRevision: target.revision }) }}
    onSaved={() => onSaved(success)}>
    {children}
  </TeamChange>;
}

function useList(domainId: string, initial: string) {
  const [view, setView] = useState(initial);
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  return {
    view, query, message, matches: catalogSearch(query),
    select(value: string) { setView(value); setMessage(""); },
    search(value: string) { setQuery(value); setMessage(""); },
    change: { domainId, onSaved: setMessage },
    create: { domainId, onSaved(value: string) { setQuery(""); setView(initial); setMessage(value); } },
  };
}

function Toolbar({ title, count, placeholder, list, views, children }: {
  title: string; count: number; placeholder: string; list: ReturnType<typeof useList>;
  views?: Record<string, string>; children?: ReactNode;
}) {
  return <>
    <div className="team-action-toolbar">
      <h2>{title} <span className="team-count">{count}</span></h2>
      {children}
      <input type="search" aria-label={`Search ${title.toLowerCase()}`} value={list.query} maxLength={100}
        placeholder={placeholder} onChange={(event) => list.search(event.target.value)} />
    </div>
    {views && <TeamFilters labels={views} selected={list.view} onSelect={list.select} />}
    {list.message && <p role="status" className="notice">{list.message}</p>}
  </>;
}

function Bookings({ detail }: { detail: Schedule }) {
  const { domain, resources, bookings, today } = detail;
  const list = useList(domain.id, "day");
  const [day, setDay] = useState(today);
  const schedule = list.view === "day";
  const views = { day: "Day schedule", mine: "My upcoming bookings", history: "Past and cancelled",
    ...(domain.canManage ? { paused: "Paused" } : {}) };
  const byResource = new Map<string, Schedule["bookings"]>();
  for (const booking of bookings) {
    const include = schedule ? booking.day === day && !booking.cancelledAt :
      list.view === "mine" ? booking.mine && booking.active : list.view === "history" && !booking.active;
    if (!include) continue;
    const slots = byResource.get(booking.resourceId) ?? [];
    slots.push(booking);
    byResource.set(booking.resourceId, slots);
  }
  const visible = resources.filter((resource) => list.matches(resource.name, resource.location) &&
    (schedule ? !resource.paused : list.view === "paused" ? !!resource.paused : byResource.has(resource.id)));
  return <>
    {domain.canManage && <Change {...list.create} operation="add-resource" label="Add resource" success="Resource added to the schedule.">
      <label>Resource name<input name="name" required minLength={2} maxLength={120} placeholder="Meeting room 2" /></label>
      <label>Location<input name="location" required maxLength={100} /></label>
    </Change>}
    <section>
      <Toolbar title="Resources" count={visible.length} placeholder="Search resource or location" list={list} views={views}>
        {schedule && <label className="workplace-field">Date
          <input type="date" value={day} max="9999-12-31" onChange={(event) => {
            setDay(event.target.validity.valid ? event.target.value : ""); list.select("day");
          }} /></label>}
      </Toolbar>
      <p className="muted booking-hint">Sydney time. Department members can see titles, organisers and cancellation reasons.</p>
      {visible.length ? <div className="team-items">{visible.map((resource) => {
        const slots = byResource.get(resource.id) ?? [];
        return <article className="panel content-panel team-item" key={resource.id}>
          <div className="team-item-head"><div><h3>{resource.name}</h3><p className="muted">{resource.location}</p></div>
            {schedule && day && <span className="team-status">{slots.length ? `${slots.length} booked` : "No bookings"}</span>}
          </div>
          <ul className="booking-list">{(list.view === "history" ? slots.toReversed() : slots).map((booking) =>
            <li key={booking.id}>
              <strong>{!schedule && date.format(new Date(booking.day)) + " · "}{booking.start}–{booking.end}</strong>
              <p>{booking.title} · {booking.organiser}</p>
              {booking.cancelledAt && <small>Cancelled by {booking.cancelledBy} · {time.format(new Date(booking.cancelledAt))} · {booking.reason}</small>}
              {booking.canCancel && <Change {...list.change} operation="cancel" target={booking} label="Cancel booking"
                submit="Confirm cancellation" success="Booking cancelled. The time is available again.">
                <label>Reason for cancellation<input name="note" required minLength={2} maxLength={300} /></label>
              </Change>}
            </li>)}</ul>
          <div className="register-controls">
            {schedule && day >= today && <Change {...list.change} operation="book" target={resource} label="Book a time"
              submit="Reserve" success={`Booked ${resource.name} for ${date.format(new Date(day))}.`}>
              <p>{date.format(new Date(day))} · Sydney time</p>
              <div className="workplace-pair">
                <label>Start time<input name="start" type="time" required /></label>
                <label>End time<input name="end" type="time" required /></label>
              </div>
              <input type="hidden" name="day" value={day} />
              <label>Booking title<input name="title" required minLength={2} maxLength={120} /></label>
            </Change>}
            {domain.canManage && (schedule || list.view === "paused") &&
              <Change {...list.change} operation={resource.paused ? "resume" : "pause"} target={resource}
                label={resource.paused ? "Resume bookings" : "Pause bookings"} success={resource.paused ? "Resource returned to the schedule." : "Resource paused."}>
                <p>{resource.paused ? "Members can book this resource again." :
                  "Pausing hides this resource from the schedule. Finish or cancel outstanding bookings first."}</p>
              </Change>}
          </div>
        </article>;
      })}</div> : <p className="muted team-list-empty">{!resources.length ? domain.canManage ?
        "Add the first room, vehicle or shared item to start taking bookings." : "A department administrator can add bookable resources." :
        list.view === "mine" ? "No upcoming bookings match this view." : "No resources match this view."}</p>}
    </section>
  </>;
}

function Units({ label, field = "quantity", value, min = 0 }: { label: string; field?: string; value?: number; min?: number }) {
  return <label>{label}<input name={field} type="number" min={min} max={1000000000} step={1} defaultValue={value} required /></label>;
}

function Stock({ detail }: { detail: Inventory }) {
  const { domain, items } = detail;
  const list = useList(domain.id, "all");
  const visible = items.filter((item) => list.matches(item.code, item.name, item.location, item.unit) &&
    (list.view === "all" || (list.view === "empty" ? !item.quantity : item.quantity <= item.reorderLevel)));
  return <>
    {domain.canManage && <Change {...list.create} operation="add-item" label="Add stock item" success="Item and opening balance recorded.">
      <div className="workplace-pair">
        <label>Item code<input name="code" required maxLength={40} /></label>
        <label>Item name<input name="name" required minLength={2} maxLength={120} /></label>
        <label>Storage location<input name="location" required maxLength={100} /></label>
        <label>Unit<input name="unit" required maxLength={30} placeholder="Boxes" /></label>
        <Units label="Opening quantity" value={0} />
        <Units label="Reorder level" field="reorderLevel" value={0} />
      </div>
    </Change>}
    <section>
      <Toolbar title="Stock items" count={visible.length} list={list} placeholder="Search code, item, unit or location"
        views={{ all: "All items", low: "Needs reordering", empty: "Out of stock" }} />
      {visible.length ? <div className="team-items">{visible.map((item) => {
        const low = item.quantity <= item.reorderLevel;
        const saved = detail.handoffs.saved[item.id];
        return <article className="panel content-panel team-item" key={`${item.id}:${item.revision}`}>
          <div className="team-item-head">
            <div><h3>{item.name}</h3><p className="muted">{item.code} · {item.location}</p></div>
            <span className="team-status" data-overdue={low}>{!item.quantity ? "Out of stock" : low ? "Low stock" : "In stock"}</span>
          </div>
          <p className="stock-balance"><strong>{item.quantity}</strong> {item.unit} <span className="muted">· Reorder at {item.reorderLevel}</span></p>
          <div className="register-controls">
            {(["use", "receive", "count"] as const).map((operation) => {
              const label = { use: "Record usage", receive: "Receive stock", count: "Record stocktake" }[operation];
              return (operation === "use" ? item.quantity > 0 : domain.canManage) &&
                <Change key={operation} {...list.change} operation={operation} target={item} label={label} success={`Updated the balance for ${item.name}.`}>
                  <Units label={operation === "count" ? "Counted quantity" : operation === "use" ? "Quantity used" : "Quantity received"}
                    min={operation === "count" ? 0 : 1} />
                  <label>Movement note<input name="note" required minLength={2} maxLength={300} /></label>
                </Change>;
            })}
            {domain.canManage && <Change {...list.change} target={item} operation="settings" label="Edit settings" submit="Save settings"
              success="Stock settings saved.">
              <label>Storage location<input name="location" required maxLength={100} defaultValue={item.location} /></label>
              <Units label="Reorder level" field="reorderLevel" value={item.reorderLevel} />
            </Change>}
          </div>
          {low && (detail.handoffs.choices.length ?
            <ToolHandoff source={{ kind: "stock", id: item.id, domainId: domain.id, version: item.revision }}
              choices={detail.handoffs.choices} saved={saved} department={domain.name}
              stock={{ ...item, period: detail.period }} /> :
            <p className="field-hint">To request replenishment, you need access to a department with Spend requests.</p>)}
          {!low && saved?.href && <p><Link className="text-link" href={saved.href}>View latest spend request</Link></p>}
          <details className="team-history">
            <summary>History · {item.movements.length}</summary>
            <ol>{item.movements.map((movement, index) => <li key={index}>
              <strong>{movement.kind}{movement.change ? ` ${movement.change > 0 ? "+" : ""}${movement.change}` : ""} · Balance {movement.balance}</strong>
              <small>{movement.actor} · {time.format(new Date(movement.at))}</small><p>{movement.note}</p>
            </li>)}</ol>
          </details>
        </article>;
      })}</div> : <p className="muted team-list-empty">{items.length ? "No items match this view." :
        domain.canManage ? "Add an item with its opening count and reorder level." : "A department administrator can add stock items."}</p>}
    </section>
  </>;
}

function ArticleFields({ content }: { content?: Pick<Version, "title" | "topic" | "body"> }) {
  return <>
    <label>Article title<input name="title" required minLength={2} maxLength={120} defaultValue={content?.title} /></label>
    <label>Topic<input name="topic" required maxLength={60} defaultValue={content?.topic} /></label>
    <label>Article text<textarea name="body" rows={8} required minLength={2} maxLength={12000} defaultValue={content?.body} /></label>
    <p className="muted">Only department administrators can read a draft. Members keep the current article until you publish.</p>
  </>;
}

function PublishedVersion({ version }: { version: Version }) {
  return <div className="knowledge-version">
    <strong>{version.title}</strong>
    <p className="muted">{version.topic} · Version {version.version} · {version.publisher} · {time.format(new Date(version.at))}</p>
    <p className="knowledge-text">{version.body}</p>
  </div>;
}

function KnowledgeBase({ detail }: { detail: Knowledge }) {
  const { articles, domain } = detail;
  const list = useList(domain.id, "current");
  const [topic, setTopic] = useState("");
  const rows = articles.flatMap((item) => {
    const editor = "draft" in item ? item : null;
    if (!!editor?.archived !== (list.view === "archived") || (list.view === "drafts" && !editor?.draft)) return [];
    const text = editor?.draft ?? item.live;
    return text ? [{ id: item.id, text, live: item.live, editor }] : [];
  });
  const topics = Array.from(new Set(rows.map(({ text }) => text.topic))).sort();
  const visible = rows.filter(({ text }) => (!topic || text.topic === topic) && list.matches(text.title, text.topic, text.body));
  const saved = (message: string) => { setTopic(""); list.create.onSaved(message); };
  return <>
    {domain.canManage && <Change domainId={domain.id} onSaved={saved} operation="new-article" label="New article"
      submit="Save draft" success="Draft saved. Review the text before publishing."><ArticleFields /></Change>}
    <section>
      <Toolbar title="Articles" count={visible.length} list={{ ...list, select(value) { setTopic(""); list.select(value); } }}
        placeholder="Search title, topic or text" views={domain.canManage ? { current: "Current", drafts: "Drafts", archived: "Archived" } : undefined}>
        <label className="workplace-field">Topic<select aria-label="Filter by topic" value={topic} onChange={(event) => setTopic(event.target.value)}>
          <option value="">All topics</option>{topics.map((value) => <option key={value}>{value}</option>)}
        </select></label>
      </Toolbar>
      {visible.length ? <div className="knowledge-list">{visible.map(({ id, text, live, editor }) =>
        <article id={`article-${id}`} tabIndex={-1} className="panel content-panel team-item" key={`${id}:${editor?.revision ?? live?.version}`}>
          <div className="team-item-head">
            <div><h3>{text.title}</h3><p className="muted">{text.topic} · {editor && (editor.draft || editor.archived) ?
              `${editor.editor} · ${time.format(new Date(editor.updatedAt))}` :
              live && `Published by ${live.publisher} · ${time.format(new Date(live.at))}`}</p></div>
            <span className="team-status" data-overdue={!!editor?.draft && !editor.archived}>{editor?.archived ? "Archived" :
              editor?.draft ? live ? "Draft update" : "Draft" : `Version ${live?.version}`}</span>
          </div>
          {editor?.source && <p className="field-hint">Created from <Link href={editor.source.href}>
            {editor.source.filename} · v{editor.source.version}</Link> · {editor.source.skill}
            {!editor.source.current && <strong> · Source changed or archived. Review the article before using it.</strong>}</p>}
          {!editor?.draft && (text.body.length > 500 || text.body.split("\n").length > 6) ?
            <details className="team-history"><summary>Read article</summary><p className="knowledge-text">{text.body}</p></details> :
            <p className="knowledge-text">{text.body}</p>}
          {editor && <>
            {live && editor.draft && <details className="team-history">
              <summary>{editor.archived ? "Last published version" : "What members see"}</summary>
              <PublishedVersion version={live} />
            </details>}
            <div className="register-controls">
              {editor.archived ? <Change domainId={domain.id} onSaved={saved} target={editor}
                operation="restore" label="Restore as draft" success="Restored as a private draft.">
                <p>Members will see this article after you publish it again.</p>
              </Change> : <>
                <Change domainId={domain.id} onSaved={saved} target={editor} operation="edit-article" label={editor.draft ? "Edit draft" : "Draft update"}
                  submit="Save draft" success="Draft saved. Review the text before publishing."><ArticleFields content={text} /></Change>
                {editor.draft && <Change domainId={domain.id} onSaved={saved} target={editor} operation="publish" label="Publish article"
                  submit="Confirm publication" success="Article published to department members.">
                  <p>Publish the saved draft of “{text.title}” to {domain.name}? {live && `It will replace version ${live.version}.`}</p>
                </Change>}
                <Change domainId={domain.id} onSaved={saved} target={editor} operation="archive" label="Archive article"
                  submit="Confirm archive" success="Article archived.">
                  <p>Remove this article from the department’s knowledge base and keep it in the administrator archive?</p>
                </Change>
              </>}
            </div>
            {editor.history.length > 0 && <details className="team-history"><summary>Earlier versions · {editor.history.length}</summary>
              {editor.history.map((version) => <PublishedVersion key={version.version} version={version} />)}
            </details>}
          </>}
        </article>)}</div> : <p className="muted team-list-empty">{articles.length ? "No articles match this view." :
          domain.canManage ? "Write your first guide and review the draft before publishing." : "No articles have been published yet."}</p>}
    </section>
  </>;
}

export function WorkplaceTools({ detail }: { detail: Workspace }) {
  return <div className="team-workspace team-register">
    {detail.workplace === "resource-bookings" ? <Bookings detail={detail} /> :
      detail.workplace === "stock-control" ? <Stock detail={detail} /> : <KnowledgeBase detail={detail} />}
  </div>;
}
