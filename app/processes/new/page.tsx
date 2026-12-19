import Link from "next/link";
import { notFound } from "next/navigation";
import { AppTemplateInstaller } from "@/components/app-template-installer";
import { ProcessEditor } from "@/components/editor";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { Shell } from "@/components/shell";
import { appRegisterResourceHref, appRegisterReturn } from "@/lib/app-register";
import { departmentBackHref, departmentContext, withDepartmentContext } from "@/lib/department-navigation";
import { draftFromTemplate, processTemplates } from "@/lib/process-templates";
import { requireActor } from "@/lib/web-auth";
import { appTemplateInstallations, hrAccounts, listDomains } from "@/lib/workflow";

export default async function NewProcessPage({ searchParams }: PageProps<"/processes/new">) {
  const actor = await requireActor();
  if (actor.role !== "function_owner") notFound();
  const context = await searchParams;
  const { start, template, module } = context;
  const department = listDomains().find((item) => item.id === module);
  if (module !== undefined && !department) notFound();
  const aiAvailable = aiProviderAvailable();
  const templateId = (start === undefined || start === "template") && typeof template === "string" ? template : "";
  const draft = draftFromTemplate(templateId);
  const startMode = start === "blank" || start === "import" ? start : start === "ai" && aiAvailable ? "ai" : draft ? "template" : null;
  const register = appRegisterReturn(context);
  const backHref = department ? departmentBackHref(department.id, "apps", { ...context, departmentView: context.departmentView ?? "apps" }) :
    register?.href ?? "/processes";
  const backLabel = department ? "Request forms" : register?.label ?? "Request forms";
  const startHref = (selection: Record<string, string>, hash = "") => {
    const query = new URLSearchParams(selection);
    if (department) query.set("module", department.id);
    const href = `/processes/new?${query}${hash}`;
    if (department) return withDepartmentContext(href, { ...context, departmentView: context.departmentView ?? "apps" });
    return register ? appRegisterResourceHref(href, register.filters, register.from) : href;
  };

  if (draft?.service) return <Shell actor={actor} section={department ? "modules" : "processes"}>
    <Link className="text-link back-link" href={backHref}>← {backLabel}</Link>
    <header className="workspace-heading"><div><h1>Service requests</h1>
      <p>{department?.name ?? "Choose the department that will handle incidents and service requests."}</p>
    </div></header>
    <section className="panel content-panel">
      <AppTemplateInstaller departments={listDomains()} department={department} installations={appTemplateInstallations(actor)}
        canInstall onlyTemplate={templateId} />
    </section>
  </Shell>;

  if (!startMode) return <Shell actor={actor} section={department ? "modules" : "processes"}>
    <Link className="text-link back-link" href={backHref}>← {backLabel}</Link>
    <header className="workspace-heading catalog-heading request-form-start-heading"><div>
      <h1>New request form</h1>
      {department && <p className="request-start-department">{department.name}</p>}
      <p className="muted">Choose how to start. You’ll review the questions and who handles each request before publishing.</p>
    </div></header>
    {start === "ai" && <p className="notice">AI drafting is unavailable. Start with a template or a blank form.</p>}
    <div className="request-form-start">
      <section aria-labelledby="request-start-templates">
        <h2 id="request-start-templates">Start with a template</h2>
        <ul className="request-start-list">
          {processTemplates.map((item) => <li key={item.id}>
            <Link href={startHref({ template: item.id })} className="request-start-option">
              <span><strong>{item.title}</strong><small>{item.description}</small></span>
              <span aria-hidden="true">→</span>
            </Link>
          </li>)}
        </ul>
      </section>
      <section aria-labelledby="request-start-custom">
        <h2 id="request-start-custom">Build your own</h2>
        <ul className="request-start-list">
          <li><Link className="request-start-option" href={startHref({ start: "blank" })}>
            <span><strong>Start blank</strong><small>Name your form and add the questions people will answer.</small></span>
            <span aria-hidden="true">→</span>
          </Link></li>
          {aiAvailable && <li><Link className="request-start-option" href={startHref({ start: "ai" })}>
            <span><strong>Draft with AI</strong><small>Describe the request and get an editable form and review path.</small></span>
            <span aria-hidden="true">→</span>
          </Link></li>}
        </ul>
        <Link className="text-link request-start-import" href={startHref({ start: "import" }, "#import-process")}>Import a Daywide form</Link>
      </section>
    </div>
  </Shell>;

  return <Shell actor={actor} section={department ? "modules" : "processes"}>
    <Link className="text-link back-link" href={backHref}>← {backLabel}</Link>
    <ProcessEditor key={`${department?.id ?? ""}:${draft ? templateId : startMode}`}
      initial={{ id: null, revision: 0, draft: draft ?? { name: "", purpose: "", fields: [], escalation: null },
      ownerId: actor.id, hrReviewerId: "", questions: [] }} accounts={hrAccounts()} canPublish
      aiAvailable={aiAvailable} publishedVersion={null}
      returnTo={department ? { from: "department", context: departmentContext({ ...context, departmentView: context.departmentView ?? "apps" }) } : register}
      ownershipEvents={[]} questionHistory={[]} questionAssignments={[]}
      initialStartMode={startMode} initialTemplate={draft ? templateId : null} initialDomainId={department?.id} departmentName={department?.name} />
  </Shell>;
}
