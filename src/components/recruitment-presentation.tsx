import Link from "next/link";
import type { ReactNode } from "react";
import type { RecruitmentDesign, RecruitmentRole } from "@/lib/recruitment-fields";

export function RecruitmentBrand({ design, href }: { design: RecruitmentDesign; href?: string }) {
  const name = <><span className="recruit-brand-mark" aria-hidden="true">{design.brandName.slice(0, 1).toUpperCase()}</span>{design.brandName}</>;
  return <header className="recruit-brand">{href ? <Link href={href}>{name}</Link> : <div>{name}</div>}<span>Careers</span></header>;
}
export function RolePresentation({ design, role, children, preview = false }: {
  design: RecruitmentDesign; role: RecruitmentRole; children?: ReactNode; preview?: boolean;
}) {
  return <div className={`recruit-presentation recruit-${design.accent} recruit-${design.layout}`}>
    {preview && <div className="recruit-preview-label">Design preview · Fictional role</div>}
    <div className="recruit-public-inner">
      <RecruitmentBrand design={design} />
      <div className="recruit-role-hero">
        <p className="recruit-eyebrow">Your next chapter</p><h1>{role.title}</h1>
        <div className="recruit-tags"><span>{role.location}</span><span>{role.arrangement}</span><span>{role.employment}</span></div>
      </div>
      <div className="recruit-role-grid"><div className="recruit-role-copy">
        {design.sections.map(({ id, title }, index) => <section key={id}>
          <span className="recruit-section-number">0{index + 1}</span><div><h2>{title}</h2><p>{role[id]}</p></div>
        </section>)}
      </div><aside className="recruit-role-aside"><p className="recruit-eyebrow">Make your next move</p><h2>{design.tagline}</h2>
        <p>{design.intro}</p>{children ?? <span className="recruit-apply-preview">Apply for this role ↗</span>}
        <small>Applications are reviewed by our recruitment team.</small>
      </aside></div>
    </div>
  </div>;
}
export const sampleRecruitmentRole: RecruitmentRole = { title: "People & Culture Partner", location: "Sydney, Australia",
  arrangement: "Hybrid", employment: "Full-time", about: "Help shape how a growing team works together. This fictional role gives you room to improve everyday experiences and bring thoughtful ideas to life.",
  responsibilities: "Partner with team leads on practical people programmes.\nMake onboarding clear and welcoming.\nHelp improve the tools and processes people use every day.",
  requirements: "Experience supporting people and teams.\nClear communication and a considered approach to work.\nAn interest in making complex things feel simple." };

export function CandidateProfilePreview({ design }: { design: RecruitmentDesign }) {
  const content = { overview: "Alex is a fictional candidate with experience supporting growing teams and improving everyday employee experiences.",
    experience: "People operations specialist\nFictional Studio · 2023–present\n\nCoordinated onboarding and helped simplify internal services.",
    activity: "Application received · New\nFictional candidate · Today\n\nRecruitment conversations and recorded updates appear here." };
  return <div className={`recruit-presentation recruit-${design.accent} recruit-${design.layout}`}>
    <div className="recruit-preview-label">Design preview · Fictional candidate</div>
    <div className="recruit-profile recruit-profile-preview"><header className="recruit-profile-hero"><div className="recruit-profile-identity">
      <span className="recruit-avatar recruit-avatar-large" aria-hidden="true">AF</span><div><p className="recruit-eyebrow">Candidate profile · Private</p><h1>Alex Fictional</h1><p>People operations specialist · Sydney</p></div></div><span className="recruit-stage">New</span></header>
      <div className="stack">{design.profileSections.map((section, index) => <section key={section.id} className="panel content-panel recruit-profile-section">
        <p className="recruit-eyebrow">0{index + 1} · {section.id}</p><h2>{section.title}</h2><p className="recruit-prose">{content[section.id]}</p></section>)}</div>
    </div></div>;
}
