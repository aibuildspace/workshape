import Link from "next/link";
import { notFound } from "next/navigation";
import { RecruitmentBrand } from "@/components/recruitment-presentation";
import { publicRecruitmentRoles } from "@/lib/recruitment";
import { WorkflowError } from "@/lib/workflow";
export const dynamic = "force-dynamic";
export default async function CareersPage({ params }: PageProps<"/careers/[id]">) {
  const { id } = await params; let careers;
  try { careers = publicRecruitmentRoles(id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const { design, roles } = careers;
  return <main className={`recruit-public recruit-presentation recruit-${design.accent} recruit-${design.layout}`}>
    <div className="recruit-public-inner"><RecruitmentBrand design={design} />
      <header className="recruit-careers-hero"><div><p className="recruit-eyebrow">Find your next chapter</p><h1>{design.tagline}</h1><p>{design.intro}</p><a className="button button-primary" href="#open-roles">Explore open roles <span aria-hidden="true">↓</span></a></div><div className="recruit-careers-art" aria-hidden="true"><span /><span /><span /><span /></div></header>
      <section id="open-roles" className="recruit-open-roles"><div className="recruit-open-heading"><div><p className="recruit-eyebrow">Opportunities</p><h2>Find your place.</h2></div><span>{roles.length} open {roles.length === 1 ? "role" : "roles"}</span></div>
        {roles.map((role) => <Link key={role.id} className="recruit-opening" href={`/careers/${id}/roles/${role.id}`}><div><h3>{role.title}</h3><p>{role.location} <span>·</span> {role.arrangement} <span>·</span> {role.employment}</p></div><span aria-hidden="true">↗</span></Link>)}
        {!roles.length && <div className="recruit-opening"><div><h3>No open roles right now</h3><p>Thank you for your interest. Please check back for future opportunities.</p></div></div>}</section>
      <footer className="recruit-public-footer"><span>{design.brandName}</span><span>Careers · Powered by Workshape</span></footer>
    </div></main>;
}
