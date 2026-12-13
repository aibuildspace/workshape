import Link from "next/link";
import { notFound } from "next/navigation";
import { RolePresentation } from "@/components/recruitment-presentation";
import { RecruitmentApplication } from "@/components/recruitment-forms";
import { publicRecruitmentRole } from "@/lib/recruitment";
import { WorkflowError } from "@/lib/workflow";
export const dynamic = "force-dynamic";
export default async function PublicRolePage({ params }: PageProps<"/careers/[id]/roles/[roleId]">) {
  const { id, roleId } = await params; let published;
  try { published = publicRecruitmentRole(id, roleId); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const { design, role, version } = published;
  return <main className={`recruit-public recruit-${design.accent}`}><div className="recruit-public-back"><Link className="text-link" href={`/careers/${id}`}>← All opportunities</Link></div>
    <RolePresentation design={design} role={role}><a className="button button-primary" href="#apply">Apply for this role ↗</a></RolePresentation>
    <section id="apply" className="recruit-application"><div><p className="recruit-eyebrow">Let’s get to know you</p><h2>Start a conversation.</h2><p className="muted">Apply for {role.title}. Your application goes directly to the recruitment team.</p></div>
      <RecruitmentApplication domainId={id} roleId={roleId} version={version} /></section>
    <footer className="recruit-public-footer recruit-public-inner"><span>{design.brandName}</span><span>Powered by Workshape</span></footer>
  </main>;
}
