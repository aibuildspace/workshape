"use client";

import Link from "next/link";
import type { membershipContext } from "@/lib/resource-permissions";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { changeDomainMember, findDomainMemberCandidates } from "../../app/actions";

type Role = "admin" | "user";
type Member = { userId: string; name: string; email: string | null; role: Role; canOrganizeApps: boolean };
type Candidate = { id: string; name: string; email: string | null };
type View = { kind: "people" } | { kind: "accounts" } | { kind: "access"; person: Candidate; member?: Member };

const roles = [
  { value: "user", label: "Member", description: "Use department agents and tools and access their shared records." },
  { value: "admin", label: "Admin", description: "Configure resources, review proposals, manage members, and organize apps." },
] as const;

type Context = ReturnType<typeof membershipContext>;

function MembershipPreview({ context, person, member, role, organize }: {
  context: Context; person: Candidate; member?: Member; role: Role | null; organize: boolean;
}) {
  const admin = role === "admin";
  const implicit = context.implicitAdmins.includes(person.id);
  const has = (id: string) => context.tools.includes(id);
  const current = member ? member.role === "admin" ? "Admin" : "Member" : "No membership";
  const next = role === null ? "No membership" : admin ? "Admin" : "Member";
  return <div className="membership-preview" role="status" aria-live="polite">
    <strong>{current === next ? "Member permissions" : `${current} → ${next}`}</strong>
    {implicit ? <p>Function owners keep department admin access regardless of membership.</p> : <>
      {role === null ? <p>Removing membership ends access to department maps and tools that require membership.
        {has("employee-lifecycle") && " Existing transition assignments will no longer be accessible."}</p> : <ul>
        <li>Can read and edit process maps{context.hasAgents && " and access department agent records"}.</li>
        <li>{admin ? "Can manage members, configure resources and organize apps owned by others."
          : organize ? "Can organize apps owned by others. Cannot manage membership."
          : "Cannot manage membership or organize apps owned by others."}</li>
        {has("employee-lifecycle") && <li>Can complete assigned transition tasks on open plans.
          {admin ? " Managing plans also requires an HR role." : " Cannot manage onboarding or offboarding plans."}</li>}
        {has("recruitment") && <li>Candidate access depends on a separate Recruitment role.</li>}
        {has("action-tracker") && <li>Can read and create actions. {admin ? "Can reassign and reopen actions." : "Can complete only their own assigned actions."}</li>}
        {has("project-management") && <li>Can read and start projects and add tasks.</li>}
        {has("finance-actuals") && <li>Can read Finance records{has("finance-reports") && " and export financial reports"}.
          {admin && " Can import ledger data, approve spending and sign off months."}</li>}
        {(has("document-review") || has("document-registry")) && <li>Can read, download and upload shared documents.</li>}
        {(has("payroll-handoff") || has("hris")) && <li>HR administration requires both the HR role and department admin access.</li>}
      </ul>}
      <p>Case access still depends on participation or delegation.</p>
      {!member && !context.owner && <p>Function owners already have department admin access.</p>}
    </>}
  </div>;
}

export function DomainMembers({ domainId, members, context }: {
  domainId: string; members: Member[]; context: Context | null;
}) {
  const canManage = Boolean(context);
  const initial = context?.person;
  const initialMember = members.find(member => member.userId === initial?.id);
  const router = useRouter();
  const roleGroup = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef(false);
  const [view, setView] = useState<View>(initial
    ? { kind: "access", person: initial, member: initialMember } : { kind: "people" });
  const [reviewPerson, setReviewPerson] = useState(initial);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState<Role>(initialMember?.role ?? "user");
  const [organize, setOrganize] = useState(initialMember?.canOrganizeApps ?? false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, startTransition] = useTransition();
  const screen = canManage ? view.kind : "people";

  useEffect(() => {
    if (!restoreFocus.current) return;
    restoreFocus.current = false;
    const target = screen === "accounts" ? searchInput.current : heading.current;
    if (!target?.getClientRects().length) return;
    target.focus();
  }, [screen, confirmRemove]);

  function navigate(next: View) {
    restoreFocus.current = true;
    setView(next);
    setError("");
    setNotice("");
    setConfirmRemove(false);
  }

  function edit(person: Candidate, member?: Member) {
    setRole(member?.role ?? "user");
    setOrganize(member?.canOrganizeApps ?? false);
    navigate({ kind: "access", person, member });
  }

  function update(person: Candidate, nextRole: Role | null, isNew: boolean) {
    setError("");
    startTransition(async () => {
      const result = await changeDomainMember({
        domainId, userId: person.id, role: nextRole, canOrganizeApps: nextRole === "user" && organize,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      setReviewPerson(person);
      navigate({ kind: "people" });
      setNotice(nextRole === null ? "Member removed." : isNew ? "Member added." : "Access updated.");
      router.refresh();
    });
  }

  const target = view.kind === "access" ? view.person : reviewPerson;
  const allowed = !target || context?.owner || members.some(member => member.userId === target.id);
  const review = context && <Link className="text-link" prefetch={false}
    href={allowed ? `/admin/permissions?${new URLSearchParams({ view: "resources", department: domainId,
      ...(target ? { person: target.id } : {}) })}` : "/admin/permissions?view=departments"}>
    {allowed ? target && screen === "people" ? `Review access for ${target.name}` : "Review access" : "Department access"}
  </Link>;

  if (screen === "accounts") return <section className="domain-members-screen" aria-labelledby="domain-members-title">
    <header className="domain-account-header">
      <button className="button button-text domain-member-back" type="button" aria-label="Back to members"
        onClick={() => navigate({ kind: "people" })}>←</button>
      <h2 id="domain-members-title">Add member</h2>
    </header>
    <AccountSearch domainId={domainId} searchId={`${roleGroup}-search`} query={query} onQuery={setQuery}
      inputRef={searchInput} onSelect={edit} />
  </section>;

  if (context && screen === "access" && view.kind === "access") {
    const { member, person } = view;
    const changed = !member || member.role !== role || role === "user" && member.canOrganizeApps !== organize;
    if (confirmRemove) return <section className="domain-members-screen" aria-labelledby="domain-members-title">
      <h2 id="domain-members-title" ref={heading} tabIndex={-1}>Remove {person.name}?</h2>
      <MembershipPreview context={context} person={person} member={member} role={null} organize={false} />
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="button-group">
        <button className="button button-secondary" type="button" disabled={pending} onClick={() => {
          restoreFocus.current = true;
          setConfirmRemove(false);
          setError("");
        }}>Keep member</button>
        <button className="button button-danger" type="button" disabled={pending} onClick={() => update(person, null, false)}>
          {pending ? "Removing…" : "Remove member"}
        </button>
      </div>
    </section>;

    return <section className="domain-members-screen" aria-labelledby="domain-members-title">
      <div className="domain-members-heading">
        <button className="button button-text domain-member-back" disabled={pending} type="button"
          onClick={() => navigate(member || initial?.id === person.id ? { kind: "people" } : { kind: "accounts" })}>
          {member || initial?.id === person.id ? "← Members" : "← Search accounts"}
        </button>
        {review}
      </div>
      <div className="domain-member-identity">
        <h2 id="domain-members-title" ref={heading} tabIndex={-1}>{person.name}</h2>
        {person.email && <small>{person.email}</small>}
      </div>
      <form className="domain-member-editor" onSubmit={(event) => {
        event.preventDefault();
        if (changed && !pending) update(person, role, !member);
      }}>
        <fieldset className="domain-member-roles" disabled={pending}>
          <legend>Role</legend>
          {roles.map((option) => <label key={option.value}>
            <input type="radio" name={roleGroup} value={option.value} checked={role === option.value}
              onChange={() => setRole(option.value)} />
            <span><strong>{option.label}</strong><small>{option.description}</small></span>
          </label>)}
        </fieldset>
        <label className="domain-member-check"><input type="checkbox" checked={role === "admin" || organize}
          disabled={pending || role === "admin"} onChange={(event) => setOrganize(event.target.checked)} />
          <span>Can organize apps{role === "admin" && <small>Included for admins</small>}</span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        {changed && <MembershipPreview context={context} person={person} member={member} role={role} organize={organize} />}
        <div className="domain-member-editor-actions">
          <button type="submit" className="button button-primary" disabled={pending || !changed}>
            {pending ? "Saving…" : member ? "Save access" : "Add member"}
          </button>
          {member && <button className="button button-text domain-member-remove" type="button" disabled={pending} onClick={() => {
            restoreFocus.current = true;
            setConfirmRemove(true);
            setError("");
          }}>Remove from department</button>}
        </div>
      </form>
    </section>;
  }

  return <section className="domain-settings-members" aria-labelledby="domain-members-title">
    <div className="domain-members-heading">
      <h2 id="domain-members-title" ref={heading} tabIndex={-1}>Members</h2>
      {review}
      {canManage && <button type="button" className="button button-secondary" onClick={() => {
        setQuery("");
        navigate({ kind: "accounts" });
      }}>Add member</button>}
    </div>
    {notice && <p className="domain-member-notice" role="status">{notice}</p>}
    {members.length ? <ul className="domain-member-list">{members.map((member) => <li key={member.userId}>
      <div className="domain-member-identity"><strong>{member.name}</strong>{member.email && <small>{member.email}</small>}</div>
      <div className="domain-member-role">
        <span>{member.role === "admin" ? "Admin" : "Member"}</span>
        {member.role === "user" && member.canOrganizeApps && <small>Can organize apps</small>}
      </div>
      {canManage && <button type="button" className="button button-text domain-member-edit"
        aria-label={`Edit access for ${member.name}`} onClick={() =>
          edit({ id: member.userId, name: member.name, email: member.email }, member)}>Edit access</button>}
    </li>)}</ul> : <p className="muted domain-member-empty">No members assigned yet.</p>}
    <p className="domain-member-permissions">Department membership covers shared tools and agent records. Case access is managed separately.</p>
  </section>;
}

function AccountSearch({ domainId, searchId, query, onQuery, inputRef, onSelect }: {
  domainId: string; searchId: string; query: string; onQuery: (value: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>; onSelect: (person: Candidate) => void;
}) {
  const [results, setResults] = useState<Candidate[]>([]);
  const [cursor, setCursor] = useState<{ name: string; id: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const search = query.trim();
  const currentQuery = useRef(search);
  currentQuery.current = search;

  useEffect(() => {
    setResults([]); setCursor(null); setError("");
    if (search.length < 2) { setLoading(false); return; }
    let active = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const result = await findDomainMemberCandidates({ domainId, query: search, cursor: null });
        if (!active) return;
        if (result.error) setError(result.error);
        else { setResults(result.accounts ?? []); setCursor(result.nextCursor ?? null); }
      } catch { if (active) setError("Could not search accounts. Try again."); }
      finally { if (active) setLoading(false); }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [domainId, search]);

  async function more() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true); setError("");
    try {
      const result = await findDomainMemberCandidates({ domainId, query: search, cursor });
      if (currentQuery.current !== search) return;
      if (result.error) setError(result.error);
      else { setResults((current) => [...current, ...(result.accounts ?? [])]); setCursor(result.nextCursor ?? null); }
    } catch { setError("Could not load more accounts. Try again."); }
    finally { setLoadingMore(false); }
  }

  return <>
    <label className="sr-only" htmlFor={searchId}>Search accounts</label>
    <input ref={inputRef} id={searchId} type="search" value={query} maxLength={100}
      placeholder="Find by name or email" autoComplete="off" onChange={(event) => onQuery(event.target.value)} />
    {search.length < 2 ? <p className="muted domain-account-prompt">Enter at least two characters to find someone.</p> :
      loading ? <p className="muted domain-account-prompt" role="status">Searching…</p> :
      error ? <p className="form-error" role="alert">{error}</p> :
      results.length ? <>
        <ul className="domain-account-results">{results.map((candidate) => <li key={candidate.id}>
          <button type="button" onClick={() => onSelect(candidate)}>
            <span className="domain-member-identity"><strong>{candidate.name}</strong>{candidate.email && <small>{candidate.email}</small>}</span>
          </button>
        </li>)}</ul>
        <p className="domain-account-result-count" role="status">{results.length} {results.length === 1 ? "person" : "people"}{cursor ? " shown · Refine your search or load more" : " found"}</p>
        {cursor && <button className="button button-text domain-account-more" type="button" disabled={loadingMore}
          onClick={more}>{loadingMore ? "Loading…" : "Show more"}</button>}
      </> : <p className="muted domain-account-prompt" role="status">No matching accounts outside this department.</p>}
  </>;
}
