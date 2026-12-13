import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { RecruitmentCandidateForm, RecruitmentCsvImport, RecruitmentCvImport, RecruitmentDesigner, RecruitmentRoleForm, RecruitmentTeam } from "@/components/recruitment-forms";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { recruitmentWorkspace } from "@/lib/recruitment";
import { recruitmentStages } from "@/lib/recruitment-fields";
import { toolBack } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";
import { recruitmentTeam } from "@/lib/tool-roles";

export default async function RecruitmentPage({ params, searchParams }: PageProps<"/recruitment/[id]">) {
  const actor = await requireActor(); const { id } = await params; const query = await searchParams;
  let workspace;
  try { workspace = recruitmentWorkspace(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const { domain, candidates, roles, design } = workspace;
  const base = `/recruitment/${id}`;
  const view = query.view === "roles" || query.view === "design" || query.view === "team" || query.view === "import" || query.view === "cv" ? query.view : "candidates";
  if ((query.new !== undefined || ["design", "import", "cv"].includes(view)) && !domain.canRecruit || view === "team" && !domain.canAdmin) notFound();
  const back = toolBack(query, domain);
  const search = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  const stage = typeof query.stage === "string" && Object.hasOwn(recruitmentStages, query.stage) ? query.stage : "";
  const found = candidates.filter((candidate) => (!stage || stage === candidate.stage) &&
    [candidate.name, candidate.headline, roles.find((role) => role.id === candidate.roleId)?.draft.title ?? ""].join(" ").toLowerCase().includes(search.toLowerCase()));
  return <Shell actor={actor} section={back.section}><div className="recruit-workspace stack">
    <header className="workspace-heading catalog-heading"><div><Link className="text-link back-link" href={back.href}>← {back.label}</Link>
      <p className="recruit-eyebrow">{domain.name} · Talent workspace</p><h1>Recruitment</h1><p className="muted">Good people, from first conversation to next chapter.</p></div>
      <div className="button-group">{roles.some(({ accepting }) => accepting) && <Link className="button button-secondary" href={`/careers/${id}`} target="_blank" rel="noreferrer">View careers page ↗</Link>}
        {domain.canRecruit && <Link className="button button-primary" href={`${base}?new=${view === "roles" || roles.length === 0 ? "role" : "candidate"}`}>{view === "roles" || roles.length === 0 ? "New role" : "Add candidate"}</Link>}</div></header>
    <nav className="workspace-view-nav" aria-label="Recruitment views"><Link aria-current={view === "candidates" ? "page" : undefined} href={base}>Candidates <span className="queue-count">{candidates.length}</span></Link>
      <Link aria-current={view === "roles" ? "page" : undefined} href={`${base}?view=roles`}>Roles <span className="queue-count">{roles.length}</span></Link>
      {domain.canRecruit && <><Link aria-current={view === "import" ? "page" : undefined} href={`${base}?view=import`}>Import CSV</Link>
        <Link aria-current={view === "cv" ? "page" : undefined} href={`${base}?view=cv`}>Add CV</Link>
        <Link aria-current={view === "design" ? "page" : undefined} href={`${base}?view=design`}>Page studio</Link></>}
      {domain.canAdmin && <Link aria-current={view === "team" ? "page" : undefined} href={`${base}?view=team`}>Team</Link>}</nav>
    {query.new === "role" ? <section className="panel content-panel recruit-editor"><h2>Create a role</h2><RecruitmentRoleForm domainId={id} /></section> :
      query.new === "candidate" ? <section className="panel content-panel recruit-editor"><h2>Add a candidate</h2>{roles.length ?
        <RecruitmentCandidateForm domainId={id} roles={roles.map((role) => ({ id: role.id, title: role.draft.title }))} /> : <p>Create a role before adding candidates.</p>}</section> :
      view === "team" ? <RecruitmentTeam domainId={id} people={recruitmentTeam(actor, id)} /> :
      view === "import" ? <RecruitmentCsvImport domainId={id} roles={roles.map((role) => ({ id: role.id, title: role.draft.title }))} /> :
      view === "cv" ? <RecruitmentCvImport domainId={id} roles={roles.map((role) => ({ id: role.id, title: role.draft.title }))} /> :
      view === "design" ? <RecruitmentDesigner domainId={id} initial={design.draft} revision={design.revision} publishedRevision={design.publishedRevision}
        canPublish={actor.role === "function_owner"} aiAvailable={aiProviderAvailable()} /> :
      view === "roles" ? <div className="recruit-role-list">{roles.map((role) => <Link className="panel recruit-role-card" key={role.id} href={`${base}/roles/${role.id}`}>
        <div><span className="recruit-eyebrow">{role.accepting ? "Applications open" : role.publishedVersion ? "Applications closed" : "Draft"}</span><h2>{role.draft.title}</h2><p>{role.draft.location} · {role.draft.arrangement} · {role.draft.employment}</p></div><span aria-hidden="true">↗</span>
      </Link>)}{!roles.length && <section className="panel recruit-empty"><p className="recruit-eyebrow">Start with an opportunity</p><h2>Make room for someone great.</h2><p>Draft your first role, review the candidate experience, then publish when it’s ready.</p><Link className="button button-primary" href={`${base}?new=role`}>Create your first role</Link></section>}</div> : <>
        <div className="recruit-summary"><div><strong>{candidates.length}</strong><span>{domain.canRecruit ? "Candidates" : "Assigned candidates"}</span></div><div><strong>{candidates.filter(({ reviewStatus }) => reviewStatus === "pending").length}</strong><span>Awaiting manager</span></div><div><strong>{roles.filter(({ accepting }) => accepting).length}</strong><span>Open roles</span></div><p>{domain.canRecruit ? "Recruiter workspace" : "Hiring manager workspace"}<br />Stages and decisions are recorded by people.</p></div>
        <form className="recruit-filters" action={base}><label><span className="sr-only">Search candidates</span><input name="q" type="search" placeholder="Find a candidate or role" defaultValue={search} /></label>
          <label><span className="sr-only">Candidate stage</span><select name="stage" defaultValue={stage}><option value="">Every stage</option>{Object.entries(recruitmentStages).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><button className="button button-secondary">Filter</button></form>
        <div className="recruit-candidate-grid">{found.map((candidate) => <Link href={`${base}/candidates/${candidate.id}`} key={candidate.id} className="panel recruit-candidate-card">
          <div className="recruit-card-top"><span className="recruit-avatar" aria-hidden="true">{candidate.name.split(/\s+/).slice(0, 2).map((s) => s[0]).join("")}</span><span className="recruit-stage" data-stage={candidate.stage}>{recruitmentStages[candidate.stage]}</span></div>
          <div><h2>{candidate.name}</h2><p>{candidate.headline || "Candidate"}</p>{candidate.reviewStatus !== "none" && <small>{candidate.reviewStatus === "pending" ? "Awaiting hiring manager review" : "Manager feedback recorded"}</small>}</div><div className="recruit-card-foot"><span>{roles.find((role) => role.id === candidate.roleId)?.draft.title}</span><span aria-hidden="true">→</span></div>
        </Link>)}</div>{!found.length && <section className="panel recruit-empty"><p className="recruit-eyebrow">A considered approach to hiring</p><h2>{candidates.length ? "No candidates match." : "Your next great colleague starts here."}</h2>
          <p>{candidates.length ? "Try a different name, role, or stage." : domain.canRecruit ? "Add a candidate, import a CSV or CV, or publish a role to receive applications." : "Candidates appear when a recruiter sends them to you for review."}</p></section>}
      </>}
  </div></Shell>;
}
