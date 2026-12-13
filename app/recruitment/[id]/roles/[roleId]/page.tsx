import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { RecruitmentManagerAssignment, RecruitmentPublish, RecruitmentRoleForm } from "@/components/recruitment-forms";
import { RolePresentation } from "@/components/recruitment-presentation";
import { recruitmentHiringManagers, recruitmentRole, recruitmentWorkspace } from "@/lib/recruitment";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";
export default async function RecruitmentRolePage({ params }: PageProps<"/recruitment/[id]/roles/[roleId]">) {
  const actor = await requireActor(); const { id, roleId } = await params;
  let role; let workspace;
  try { role = recruitmentRole(actor, id, roleId); workspace = recruitmentWorkspace(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  return <Shell actor={actor} section="tools"><div className="stack recruit-workspace">
    <header className="workspace-heading"><div><Link className="text-link back-link" href={`/recruitment/${id}?view=roles`}>← Recruitment roles</Link><h1>{role.draft.title}</h1><p className="muted">{role.accepting ? `Public version ${role.publishedVersion} · Applications open` : role.publishedVersion ? "Applications closed" : "Unpublished draft"}</p></div>
      {role.accepting > 0 && <Link className="button button-secondary" href={`/careers/${id}/roles/${roleId}`} target="_blank" rel="noreferrer">View public role ↗</Link>}</header>
    {workspace.domain.canRecruit && <><section className="panel content-panel"><h2>Hiring team</h2><RecruitmentManagerAssignment key={role.revision} domainId={id} roleId={roleId} revision={role.revision}
      selected={role.hiringManagerId} managers={recruitmentHiringManagers(actor, id)} /></section>
    <details className="panel content-panel"><summary>Edit role draft</summary><RecruitmentRoleForm key={role.revision} domainId={id} role={role} /></details>
    <section className="panel content-panel stack"><h2>Review and publish</h2><p className="muted">The preview uses your saved role draft and design draft. Published pages use the published design. Existing applications keep their submitted role version.</p>
      <Link className="text-link" href={`/recruitment/${id}?view=design`}>Review page design</Link>
      {actor.role === "function_owner" ? <RecruitmentPublish domainId={id} id={roleId} revision={role.revision} accepting={Boolean(role.accepting)} /> : <p>The function owner publishes roles and opens or closes applications.</p>}</section></>}
    <RolePresentation design={workspace.design.draft} role={role.draft} />
  </div></Shell>;
}
