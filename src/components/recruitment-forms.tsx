"use client";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { recruitmentCsvAction, recruitmentMutation } from "../../app/recruitment/actions";
import { applyForRole } from "../../app/careers/actions";
import { recruitmentAccents, recruitmentStages, recruitmentStageRequiresReview, type RecruitmentDesign, type RecruitmentRole } from "@/lib/recruitment-fields";
import { CandidateProfilePreview, RolePresentation, sampleRecruitmentRole } from "./recruitment-presentation";
import { recruitmentToolRoles, type RecruitmentToolRole } from "@/lib/tool-role-definitions";

function Feedback({ error, notice }: { error: string; notice?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) ref.current?.focus(); }, [error]);
  return <>{error && <p className="notice error" role="alert" tabIndex={-1} ref={ref}>{error}</p>}{notice && <p className="notice" role="status">{notice}</p>}</>;
}
const value = (data: FormData, key: string) => String(data.get(key) ?? "");
function useMutation(domainId: string) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const run = (operation: Parameters<typeof recruitmentMutation>[1], input: unknown, next?: (id?: string) => void) => {
    setError(""); start(async () => {
      try {
        const result = await recruitmentMutation(domainId, operation, input);
        if (result.error) setError(result.error); else { next?.(result.id); router.refresh(); }
      } catch { setError("The update could not be saved. Your entries are still here; try again."); }
    });
  };
  return { run, error, pending, router };
}
function CandidateFields({ initial }: { initial?: Record<string, string> } = {}) {
  return <>
    <div className="field-grid"><label>Full name<input name="name" autoComplete="name" required minLength={2} maxLength={100} defaultValue={initial?.name} /></label>
      <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} defaultValue={initial?.email} /></label></div>
    <div className="field-grid"><label>Current role or headline<input name="headline" maxLength={160} defaultValue={initial?.headline} /></label>
      <label>Location<input name="location" autoComplete="address-level2" maxLength={100} defaultValue={initial?.location} /></label></div>
    <label>A little about the candidate<textarea name="summary" required minLength={10} maxLength={3000} rows={3} defaultValue={initial?.summary} /></label>
    <label>Experience and background<textarea name="experience" maxLength={8000} rows={5} defaultValue={initial?.experience} /></label>
  </>;
}
const detailsFrom = (data: FormData) => Object.fromEntries(["name", "email", "headline", "location", "summary", "experience"].map((key) => [key, value(data, key)]));
export function RecruitmentRoleForm({ domainId, role }: { domainId: string; role?: { id: string; revision: number; draft: RecruitmentRole } }) {
  const { run, error, pending, router } = useMutation(domainId);
  const id = useRef<string | null>(role?.id ?? null);
  return <form onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); id.current ??= crypto.randomUUID();
    run("role", { id: id.current, revision: role?.revision ?? 0,
      draft: Object.fromEntries(["title", "location", "arrangement", "employment", "about", "responsibilities", "requirements"].map((key) => [key, value(data, key)])) },
    (saved) => router.push(`/recruitment/${domainId}/roles/${saved}`)); }}>
    <fieldset className="stack recruit-form-fields" disabled={pending}>
      <div className="field-grid"><label>Role title<input name="title" required minLength={2} maxLength={120} defaultValue={role?.draft.title} /></label>
        <label>Location<input name="location" required minLength={2} maxLength={100} defaultValue={role?.draft.location} /></label></div>
      <div className="field-grid"><label>Work arrangement<select name="arrangement" defaultValue={role?.draft.arrangement ?? "Hybrid"}>
        {["On-site", "Hybrid", "Remote"].map((item) => <option key={item}>{item}</option>)}</select></label>
        <label>Employment type<select name="employment" defaultValue={role?.draft.employment ?? "Full-time"}>
          {["Full-time", "Part-time", "Contract", "Casual"].map((item) => <option key={item}>{item}</option>)}</select></label></div>
      {(["about", "responsibilities", "requirements"] as const).map((key) => <label key={key}>{({ about: "About the role", responsibilities: "Responsibilities", requirements: "Requirements" })[key]}
        <textarea name={key} required minLength={key === "about" ? 20 : 10} maxLength={5000} rows={5} defaultValue={role?.draft[key]} /></label>)}
      <p className="field-hint">Saving keeps a draft. The function owner reviews and publishes the public role separately.</p>
      <div><button className="button button-primary">{pending ? "Saving…" : "Save role draft"}</button></div>
    </fieldset><Feedback error={error} />
  </form>;
}
export function RecruitmentCandidateForm({ domainId, roles }: { domainId: string; roles: { id: string; title: string }[] }) {
  const { run, error, pending, router } = useMutation(domainId);
  const id = useRef<string | null>(null);
  return <form onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget); id.current ??= crypto.randomUUID();
    run("candidate", { id: id.current, roleId: value(data, "roleId"), details: detailsFrom(data) },
      (saved) => router.push(`/recruitment/${domainId}/candidates/${saved}`)); }}>
    <fieldset className="stack recruit-form-fields" disabled={pending}>
      <label>Recruiting for<select name="roleId" required><option value="">Choose a role</option>{roles.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}</select></label>
      <CandidateFields /><p className="field-hint">Shared only with authorised HR recruitment administrators in this department and the function owner.</p>
      <div><button className="button button-primary">{pending ? "Saving…" : "Add candidate"}</button></div>
    </fieldset><Feedback error={error} />
  </form>;
}
export function RecruitmentCandidateUpdate({ domainId, candidate, hasManagerFeedback }: { domainId: string; hasManagerFeedback: boolean; candidate: {
  id: string; revision: number; stage: keyof typeof recruitmentStages; nextStep: string; nextDate: string;
} }) {
  const { run, error, pending } = useMutation(domainId);
  const stageHelpId = useId();
  return <form onSubmit={(event) => { event.preventDefault(); const data = new FormData(event.currentTarget);
    run("update", { id: candidate.id, input: { revision: candidate.revision, stage: value(data, "stage"),
      nextStep: value(data, "nextStep"), nextDate: value(data, "nextDate"), note: value(data, "note") } }); }}>
    <fieldset className="stack recruit-form-fields" disabled={pending}>
      <label>Stage<select name="stage" defaultValue={candidate.stage} aria-describedby={!hasManagerFeedback ? stageHelpId : undefined}>
        {Object.entries(recruitmentStages).map(([id, label]) => <option key={id} value={id}
          disabled={!hasManagerFeedback && recruitmentStageRequiresReview(candidate.stage, id as keyof typeof recruitmentStages)}>{label}</option>)}
      </select></label>
      {!hasManagerFeedback && <p id={stageHelpId} className="field-hint">Complete a hiring manager review before advancing to Interview, Offer or Hired.</p>}
      <label>Next step<input name="nextStep" maxLength={1000} defaultValue={candidate.nextStep} /></label>
      <label>Next-step date<input name="nextDate" type="date" defaultValue={candidate.nextDate} /></label>
      <label>Update for the recruitment team<textarea name="note" required minLength={5} maxLength={2000} rows={3} /></label>
      <button className="button button-primary">{pending ? "Saving…" : "Record update"}</button>
    </fieldset><Feedback error={error} />
  </form>;
}
export function RecruitmentPublish({ domainId, id, revision, accepting }: { domainId: string; id: string; revision: number; accepting: boolean }) {
  const { run, pending, error } = useMutation(domainId);
  return <><div className="button-group"><button className="button button-primary" disabled={pending}
    onClick={() => run("publish", { id, revision })}>{accepting ? "Publish updated role" : "Publish and open applications"}</button>
    {accepting && <button className="button button-secondary" disabled={pending} onClick={() => run("close", { id, revision })}>Close applications</button>}</div><Feedback error={error} /></>;
}
export function RecruitmentTeam({ domainId, people }: { domainId: string; people: { id: string; name: string; revision: number; role: RecruitmentToolRole | null; inherited: boolean }[] }) {
  return <div className="stack"><section className="panel content-panel"><h2>Default tool roles</h2><p className="muted">Access applies to Recruitment in this department. Hiring managers see only candidates sent to them. Public publishing remains with the function owner.</p>
    <div className="recruit-default-roles">{Object.entries(recruitmentToolRoles).map(([id, role]) => <div key={id}><h3>{role.name}</h3><p>{role.description}</p></div>)}</div></section>
    <section className="panel content-panel"><h2>Recruitment team</h2><p className="field-hint">Choose from current department members. A role change applies immediately to profiles and CV downloads. The function owner inherits Administrator access.</p>
      <div className="stack">{people.map((person) => <RecruitmentMember key={`${person.id}-${person.revision}`} domainId={domainId} person={person} />)}</div></section></div>;
}
function RecruitmentMember({ domainId, person }: { domainId: string; person: { id: string; name: string; revision: number; role: RecruitmentToolRole | null; inherited: boolean } }) {
  const { run, pending, error } = useMutation(domainId);
  return <form className="recruit-member" onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget);
    run("tool-role", { userId: person.id, role: value(data, "role") || null, revision: person.revision }); }}>
    <strong>{person.name}{person.inherited && <small> · Inherited access</small>}</strong>
    <label><span className="sr-only">Tool role for {person.name}</span><select name="role" defaultValue={person.role ?? ""} disabled={pending}>
      <option value="">No tool access</option>{Object.entries(recruitmentToolRoles).map(([id, role]) => <option key={id} value={id}>{role.name}</option>)}</select></label>
    <button className="button button-secondary" disabled={pending}>Update role</button><Feedback error={error} /></form>;
}
export function RecruitmentManagerAssignment({ domainId, roleId, revision, selected, managers }: { domainId: string; roleId: string; revision: number; selected: string | null; managers: { id: string; name: string }[] }) {
  const { run, pending, error } = useMutation(domainId);
  return <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); run("assign-manager", { roleId, revision, userId: value(data, "userId") || null }); }}>
    <fieldset className="recruit-assignment" disabled={pending}><label>Hiring manager<select name="userId" defaultValue={selected ?? ""}>
      <option value="">Choose a hiring manager</option>{selected && !managers.some(({ id }) => id === selected) && <option value={selected}>Previous manager · access unavailable</option>}
      {managers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select></label><button className="button button-secondary">Save assignment</button></fieldset>
    <p className="field-hint">An administrator assigns the Hiring manager tool role in Recruitment → Team. Candidates already sent retain their recorded reviewer until recalled.</p><Feedback error={error} /></form>;
}
export function RecruitmentReviewRequest({ domainId, id, revision, pendingReview }: { domainId: string; id: string; revision: number; pendingReview: boolean }) {
  const { run, pending, error } = useMutation(domainId);
  return <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget);
    run("request-review", { id, input: { revision, recall: pendingReview, note: value(data, "note") } }); }}>
    <fieldset className="stack recruit-form-fields" disabled={pending}><label>{pendingReview ? "Reason to recall review" : "Note for the hiring manager"}<textarea name="note" required minLength={5} maxLength={2000} rows={3} /></label>
      <button className="button button-secondary">{pendingReview ? "Recall manager review" : "Send to hiring manager"}</button></fieldset><Feedback error={error} /></form>;
}
export function RecruitmentManagerReview({ domainId, id, revision }: { domainId: string; id: string; revision: number }) {
  const { run, pending, error } = useMutation(domainId);
  return <form onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget);
    run("manager-review", { id, input: { revision, outcome: value(data, "outcome"), note: value(data, "note") } }); }}>
    <fieldset className="stack recruit-form-fields" disabled={pending}><label>Recommendation<select name="outcome" required><option value="">Choose a recommendation</option><option value="advance">Advance</option><option value="hold">Hold for discussion</option><option value="decline">Do not advance</option></select></label>
      <label>Feedback for the recruiter<textarea name="note" required minLength={5} maxLength={2000} rows={5} /></label><p className="field-hint">Your recommendation returns to the recruiter. It does not change the recruitment stage.</p>
      <button className="button button-primary">Record recommendation</button></fieldset><Feedback error={error} /></form>;
}
export function RecruitmentCsvImport({ domainId, roles }: { domainId: string; roles: { id: string; title: string }[] }) {
  const router = useRouter(); const formRef = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition(); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<{ digest: string; rows: { name: string; email: string; exists: boolean }[] } | null>(null);
  function submit(mode: "preview" | "import") {
    const form = formRef.current; if (!form || !form.reportValidity()) return;
    const data = new FormData(form); if (preview) data.set("digest", preview.digest);
    setError(""); setNotice(""); start(async () => { try {
      const result = await recruitmentCsvAction(domainId, mode, data);
      if (result.error) setError(result.error);
      else if (result.preview) setPreview(result.preview);
      else if (result.result) { setNotice(`${result.result.imported} candidates imported. ${result.result.skipped} already recorded and skipped.`); setPreview(null); router.refresh(); }
    } catch { setError("The CSV could not be imported. Your selected file is still here."); } });
  }
  return <section className="panel content-panel recruit-editor"><h2>Import candidate CSV</h2><p className="muted">Import up to 200 candidates for one vacancy. Review the rows before saving. Existing candidates are skipped and their profiles stay intact.</p>
    <a className="text-link" href="/templates/recruitment-candidates.csv" download>Download example CSV</a>
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); submit("preview"); }} onChange={() => { setPreview(null); setNotice(""); }}>
      <fieldset className="stack recruit-form-fields" disabled={pending}><label>Vacancy<select name="roleId" required><option value="">Choose a vacancy</option>{roles.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}</select></label>
        <label>Candidate CSV<input name="file" type="file" accept=".csv,text/csv" required /></label><small>Headers: name,email,headline,location,summary,experience · Up to 500 KB.</small>
        <div><button className="button button-secondary">{pending ? "Checking…" : "Review CSV"}</button></div></fieldset></form>
    {preview && <div className="recruit-import-preview"><h3>{preview.rows.length} candidates reviewed</h3><ul>{preview.rows.map((row, index) => <li key={index}><span><strong>{row.name}</strong><small>{row.email}</small></span><span>{row.exists ? "Already recorded · skip" : "Ready to import"}</span></li>)}</ul>
      <button className="button button-primary" disabled={pending} onClick={() => submit("import")}>Import reviewed candidates</button></div>}<Feedback error={error} notice={notice} /></section>;
}
export function RecruitmentCvImport({ domainId, roles }: { domainId: string; roles: { id: string; title: string }[] }) {
  const router = useRouter(); const fileRef = useRef<HTMLInputElement>(null); const candidateId = useRef<string | null>(null);
  const [pending, setPending] = useState(false); const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ filename: string; digest: string; truncated: boolean; details: Record<string, string> } | null>(null);
  async function send(mode: "preview" | "save", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault(); const file = fileRef.current?.files?.[0]; if (!file) { setError("Choose a Word or PDF CV."); return; }
    const data = new FormData(); data.set("file", file); data.set("operation", mode);
    if (mode === "save" && event && preview) {
      const fields = new FormData(event.currentTarget); candidateId.current ??= crypto.randomUUID();
      data.set("digest", preview.digest); data.set("candidate", JSON.stringify({ id: candidateId.current, roleId: value(fields, "roleId"), details: detailsFrom(fields) }));
    }
    setPending(true); setError("");
    try {
      const response = await fetch(`/api/recruitment/${domainId}/cv`, { method: "POST", body: data }); const body = await response.json();
      if (!response.ok) { setError(body.error ?? "The CV could not be read. Keep your draft and try again."); return; }
      if (mode === "preview") { setPreview(body); candidateId.current = null; }
      else { router.push(`/recruitment/${domainId}/candidates/${body.id}`); router.refresh(); }
    } catch { setError("The CV could not be read or saved. Your draft is still here."); }
    finally { setPending(false); }
  }
  return <section className="panel content-panel recruit-editor"><h2>Add a Word or PDF CV</h2><p className="muted">Extract readable text locally, check the candidate details, and save. The original CV is retained with the private profile. No CV content is sent to AI.</p>
    <div className="stack"><label>Candidate CV<input type="file" ref={fileRef} accept=".pdf,.docx" disabled={pending} onChange={() => { setPreview(null); setError(""); }} /></label>
      <div><button type="button" className="button button-secondary" disabled={pending} onClick={() => void send("preview")}>{pending ? "Reading…" : "Read CV"}</button></div></div>
    {preview && <form key={preview.digest} onSubmit={(event) => void send("save", event)}><p className="notice">Read {preview.filename}. Verify the name and email and add a short summary before saving.{preview.truncated ? " The background field shows the first 8,000 characters; the full original is retained." : ""}</p>
      <fieldset className="stack recruit-form-fields" disabled={pending}><label>Vacancy<select name="roleId" required><option value="">Choose a vacancy</option>{roles.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}</select></label>
        <CandidateFields initial={preview.details} /><div><button className="button button-primary">Save candidate and CV</button></div></fieldset></form>}<Feedback error={error} /></section>;
}
export function RecruitmentDesigner({ domainId, initial, revision, publishedRevision, canPublish, aiAvailable }: {
  domainId: string; initial: RecruitmentDesign; revision: number; publishedRevision: number | null; canPublish: boolean; aiAvailable: boolean;
}) {
  const { run, pending, error } = useMutation(domainId);
  const [design, setDesign] = useState(initial);
  const [brief, setBrief] = useState("");
  const [proposing, setProposing] = useState(false);
  const [aiError, setAiError] = useState("");
  const [proposal, setProposal] = useState<{ design: RecruitmentDesign; rationale: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [preview, setPreview] = useState<"role" | "candidate">("role");
  async function suggest() {
    setProposing(true); setAiError(""); setProposal(null);
    try {
      const response = await fetch(`/api/recruitment/${domainId}/design`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief, design }) });
      const body = await response.json();
      if (!response.ok) { setAiError(body.error ?? "The AI design is unavailable. Continue editing manually."); return; }
      setProposal(body);
    } catch { setAiError("The AI design is unavailable. Your page settings are still here."); }
    finally { setProposing(false); }
  }
  return <div className="recruit-designer"><div className="recruit-design-controls stack">
    <section className="panel content-panel stack"><div><p className="recruit-eyebrow">Page studio</p><h2>Make it yours</h2></div>
      <p className="muted">Design your public careers pages and the appearance of private candidate profiles.</p>
      <label>Brand name<input value={design.brandName} minLength={2} maxLength={70} onChange={(e) => setDesign({ ...design, brandName: e.target.value })} /></label>
      <label>Headline<input value={design.tagline} minLength={4} maxLength={110} onChange={(e) => setDesign({ ...design, tagline: e.target.value })} /></label>
      <label>Introduction<textarea rows={3} value={design.intro} maxLength={350} onChange={(e) => setDesign({ ...design, intro: e.target.value })} /></label>
      <div className="field-grid"><label>Colour<select value={design.accent} onChange={(e) => setDesign({ ...design, accent: e.target.value as RecruitmentDesign["accent"] })}>
        {Object.entries(recruitmentAccents).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
        <label>Layout<select value={design.layout} onChange={(e) => setDesign({ ...design, layout: e.target.value as RecruitmentDesign["layout"] })}><option value="editorial">Editorial</option><option value="compact">Compact</option></select></label></div>
      {design.sections.map((section, index) => <div key={section.id} className="recruit-section-control">
        <label>{section.id === "about" ? "Overview heading" : section.id === "responsibilities" ? "Responsibilities heading" : "Requirements heading"}
          <input value={section.title} maxLength={60} onChange={(e) => setDesign({ ...design, sections: design.sections.map((s) => s.id === section.id ? { ...s, title: e.target.value } : s) })} /></label>
        <button className="button button-text" disabled={index === 0 || pending || proposing} aria-label={`Move ${section.title} earlier`} onClick={() => {
          const sections = [...design.sections]; [sections[index - 1], sections[index]] = [sections[index], sections[index - 1]]; setDesign({ ...design, sections });
        }}>↑</button></div>)}
      <h3>Candidate profile sections</h3>
      {design.profileSections.map((section, index) => <div key={section.id} className="recruit-section-control">
        <label>{section.id === "overview" ? "Profile overview heading" : section.id === "experience" ? "Profile experience heading" : "Profile history heading"}
          <input value={section.title} maxLength={60} onChange={(e) => setDesign({ ...design, profileSections: design.profileSections.map((s) => s.id === section.id ? { ...s, title: e.target.value } : s) })} /></label>
        <button className="button button-text" disabled={index === 0 || pending || proposing} aria-label={`Move profile ${section.title} earlier`} onClick={() => {
          const profileSections = [...design.profileSections]; [profileSections[index - 1], profileSections[index]] = [profileSections[index], profileSections[index - 1]]; setDesign({ ...design, profileSections });
        }}>↑</button></div>)}
      <div className="button-group"><button className="button button-secondary" disabled={pending || proposing || Boolean(proposal)} onClick={() => run("design", { revision, design, publish: false }, () => setNotice("Design draft saved. Public pages keep their published design."))}>Save draft</button>
        {canPublish && <button className="button button-primary" disabled={pending || proposing || Boolean(proposal)} onClick={() => run("design", { revision, design, publish: true }, () => setNotice("Design published to careers pages."))}>Publish design</button>}</div>
      <small className="muted">{publishedRevision === null ? "Public pages use the starter design until publication." : `Published design revision ${publishedRevision}.`} {canPublish ? "Review the preview before publishing." : "The function owner publishes public changes."}</small>
      <Feedback error={error} notice={notice} />
    </section>
    <section className="panel content-panel stack"><h2>Describe a direction</h2><p className="muted">Ask AI for a page design. Review the suggestion before using it.</p>
      <label>Design brief<textarea value={brief} onChange={(e) => setBrief(e.target.value)} maxLength={1200} rows={4} placeholder="A refined navy design, concise headings, and responsibilities first." disabled={proposing} /></label>
      <p className="field-hint">AI receives this brief and page settings. Keep candidate details out of the brief.</p>
      <button className="button button-secondary" onClick={() => void suggest()} disabled={!aiAvailable || proposing || pending || brief.trim().length < 5}>{proposing ? "Designing…" : "Suggest design with AI"}</button>
      {!aiAvailable && <p className="field-hint">Ask the function owner to configure AI, or use the manual controls above.</p>}
      <Feedback error={aiError} />
      {proposal && <div className="recruit-proposal"><strong>Proposed design</strong><p>{proposal.rationale}</p><p className="field-hint">The preview shows this proposal. Use it to replace the editable draft.</p>
        <div className="button-group"><button className="button button-primary" onClick={() => { setDesign(proposal.design); setProposal(null); setNotice(""); }}>Use suggestion</button>
          <button className="button button-secondary" onClick={() => setProposal(null)}>Discard</button></div></div>}
    </section></div>
    <div className="recruit-design-preview"><div className="recruit-preview-tabs" role="group" aria-label="Design preview">
      <button aria-pressed={preview === "role"} onClick={() => setPreview("role")}>Public role page</button>
      <button aria-pressed={preview === "candidate"} onClick={() => setPreview("candidate")}>Private candidate profile</button>
    </div>{preview === "role" ? <RolePresentation design={proposal?.design ?? design} role={sampleRecruitmentRole} preview /> :
      <CandidateProfilePreview design={proposal?.design ?? design} />}</div>
  </div>;
}
export function RecruitmentApplication({ domainId, roleId, version }: { domainId: string; roleId: string; version: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [received, setReceived] = useState(false);
  const [stale, setStale] = useState(false);
  const id = useRef<string | null>(null);
  if (received) return <div className="recruit-application-success" role="status"><span aria-hidden="true">✓</span><h2>Application received</h2><p>Thank you for your interest. Our recruitment team will review your application and contact you if there is a next step.</p></div>;
  return <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const data = new FormData(event.currentTarget); id.current ??= crypto.randomUUID(); setError(""); setStale(false);
    start(async () => { try {
      const result = await applyForRole(domainId, roleId, { id: id.current, version, details: detailsFrom(data), consent: data.get("consent") === "on", website: value(data, "website") });
      if ("error" in result) { setError(result.error); setStale(result.stale); } else setReceived(true);
    } catch { setError("Your application could not be sent. Your entries are still here; please try again."); } });
  }}><fieldset className="stack recruit-form-fields" disabled={pending}>
    <div className="field-grid"><label>Full name<input name="name" required minLength={2} maxLength={100} autoComplete="name" /></label>
      <label>Email address<input name="email" type="email" required maxLength={254} autoComplete="email" /></label></div>
    <div className="field-grid"><label>Current role or headline<input name="headline" maxLength={160} /></label><label>Location<input name="location" maxLength={100} /></label></div>
    <label>Tell us a little about yourself<textarea name="summary" rows={4} required minLength={10} maxLength={3000} /></label>
    <label>Relevant experience<textarea name="experience" rows={6} maxLength={8000} /><small>Share relevant background or paste a plain-text CV. Please leave out sensitive personal information.</small></label>
    <div className="recruit-honeypot" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
    <label className="recruit-consent"><input name="consent" type="checkbox" required /><span>I agree to share these details with the recruitment team for this application.</span></label>
    <div><button className="button button-primary">{pending ? "Sending application…" : "Send application"}</button></div>
  </fieldset><Feedback error={error} />{stale && <button type="button" className="button button-secondary" onClick={() => router.refresh()}>Load latest role</button>}</form>;
}
