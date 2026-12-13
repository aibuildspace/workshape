import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { RecruitmentCandidateUpdate, RecruitmentManagerReview, RecruitmentReviewRequest } from "@/components/recruitment-forms";
import { formatDate, formatTimestamp } from "@/components/case-display";
import { recruitmentCandidate } from "@/lib/recruitment";
import { recruitmentStages } from "@/lib/recruitment-fields";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";
export default async function CandidatePage({ params }: PageProps<"/recruitment/[id]/candidates/[candidateId]">) {
  const actor = await requireActor(); const { id, candidateId } = await params;
  let record;
  try { record = recruitmentCandidate(actor, id, candidateId); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const { candidate, role, design, events } = record;
  const content = {
    overview: <p className="recruit-prose">{candidate.summary}</p>,
    experience: <p className="recruit-prose">{candidate.experience || "No additional experience recorded yet."}</p>,
    activity: <ol className="timeline">{events.map((event) => <li key={event.id}><strong>{event.action} · {recruitmentStages[event.stage]}</strong><span>{event.actorName ?? "Candidate"} · {formatTimestamp(event.at)}{event.assigneeName ? ` · Assigned to ${event.assigneeName}` : ""}</span>{event.note && <p className="recruit-prose">{event.note}</p>}</li>)}</ol>,
  };
  return <Shell actor={actor} section="tools"><div className={`recruit-profile recruit-${design.accent} recruit-${design.layout}`}>
    <Link className="text-link back-link" href={`/recruitment/${id}`}>← Candidates</Link>
    <header className="recruit-profile-hero"><div className="recruit-profile-identity"><span className="recruit-avatar recruit-avatar-large" aria-hidden="true">{candidate.name.split(/\s+/).slice(0, 2).map((s) => s[0]).join("")}</span>
      <div><p className="recruit-eyebrow">Candidate profile · Private</p><h1>{candidate.name}</h1><p>{candidate.headline || role.title}{candidate.location ? ` · ${candidate.location}` : ""}</p></div></div>
      <span className="recruit-stage" data-stage={candidate.stage}>{recruitmentStages[candidate.stage]}</span></header>
    <div className="recruit-profile-grid"><div className="stack">{design.profileSections.map((section, index) =>
      <section key={section.id} className="panel content-panel recruit-profile-section"><p className="recruit-eyebrow">0{index + 1} · {section.id}</p><h2>{section.title}</h2>{content[section.id]}</section>)}
    </div><aside className="stack"><section className="panel content-panel recruit-contact"><p className="recruit-eyebrow">The application</p><h2>{role.title}</h2><a className="text-link" href={`mailto:${candidate.email}`}>{candidate.email}</a><dl>
      <div><dt>Added</dt><dd>{formatDate(candidate.createdAt)}</dd></div><div><dt>Source</dt><dd>{candidate.source === "application" ? "Careers page" : "Recruitment team"}</dd></div>
      {candidate.roleVersion && <div><dt>Role version</dt><dd>v{candidate.roleVersion}</dd></div>}
      {candidate.nextDate && <div><dt>Next conversation</dt><dd>{formatDate(candidate.nextDate)}</dd></div>}</dl>{candidate.nextStep && <p className="recruit-prose">{candidate.nextStep}</p>}</section>
      {record.hasCv && <section className="panel content-panel"><h2>Candidate CV</h2><a className="text-link" href={`/api/recruitment/${id}/candidates/${candidate.id}/cv`}>Download original CV</a></section>}
      <section className="panel content-panel"><h2>Hiring manager review</h2><p className="muted">{candidate.reviewStatus === "pending" ? `Awaiting ${record.reviewerName ?? "the assigned manager"}.` : candidate.reviewStatus === "completed" ? `Recommendation from ${record.reviewerName}: ${candidate.reviewOutcome}. The recruiter records the next stage.` : "Recruiter screening → Hiring manager feedback → Recruiter decision"}</p>
        {record.canReview && <RecruitmentManagerReview key={candidate.revision} domainId={id} id={candidate.id} revision={candidate.revision} />}
        {record.canRecruit && !["hired", "closed"].includes(candidate.stage) && <><Link className="text-link" href={`/recruitment/${id}/roles/${candidate.roleId}`}>Manage vacancy and hiring manager</Link>
          <RecruitmentReviewRequest key={candidate.revision} domainId={id} id={candidate.id} revision={candidate.revision} pendingReview={candidate.reviewStatus === "pending"} /></>}
      </section>
      {record.canRecruit && candidate.reviewStatus !== "pending" && <section className="panel content-panel"><h2>Recruiter update</h2><RecruitmentCandidateUpdate key={candidate.revision} domainId={id} hasManagerFeedback={candidate.reviewStatus === "completed"}
        candidate={{ id: candidate.id, revision: candidate.revision, stage: candidate.stage, nextStep: candidate.nextStep, nextDate: candidate.nextDate }} /></section>}</aside></div>
  </div></Shell>;
}
