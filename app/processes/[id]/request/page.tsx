import { randomUUID } from "node:crypto";
import Link from "next/link";
import { departmentBackHref, departmentBackLabel } from "@/lib/department-navigation";
import { notFound } from "next/navigation";
import { RequestForm } from "@/components/forms";
import { RequestMapLinks } from "@/components/request-map-links";
import { requestFormMaps } from "@/lib/department-process-maps";
import { RequestPreview } from "@/components/request-preview";
import { Shell } from "@/components/shell";
import { accountById, requestManagerId } from "@/lib/accounts";
import { appRegisterReturn } from "@/lib/app-register";
import { processTitle } from "@/lib/process";
import { teamToolCatalog } from "@/lib/team-tools";
import { deskDestination } from "@/lib/team-views";
import { requireActor } from "@/lib/web-auth";
import { processDomainAssignments, publishedProcess, serviceResponderName, WorkflowError } from "@/lib/workflow";

export default async function IntakePage({ params, searchParams }: PageProps<"/processes/[id]/request">) {
  const actor = await requireActor();
  const { id } = await params;
  const context = await searchParams;
  const { from } = context;
  let process;
  try { process = publishedProcess(id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const service = process.definition.service;
  const responderName = service ? serviceResponderName(actor, id, process.version) : null;
  const managerId = service ? null : requestManagerId(actor);
  const managerName = managerId ? accountById(managerId)?.name : undefined;
  const departmentId = processDomainAssignments([id]).get(id);
  const desk = from === "desk" && service && departmentId && teamToolCatalog(actor)
    .some((tool) => tool.id === "service-desk" && tool.domainId === departmentId) ? deskDestination(departmentId) : undefined;
  const register = appRegisterReturn(context, id);
  const backHref = from === "home" ? "/" : desk?.href ?? register?.href ??
    (departmentId ? departmentBackHref(departmentId, "apps", { ...context, departmentView: context.departmentView ?? "apps" }) : "/processes");
  const backLabel = from === "home" ? "Home" : desk?.label ?? register?.label ?? departmentBackLabel(context, "Request forms");
  return <Shell actor={actor} section="processes">
    <Link href={backHref} className="text-link back-link">← {backLabel}</Link>
    <header className="intake-heading">
      <h1>{processTitle(process.definition.name)}</h1>
      <p>{process.definition.purpose}</p>
      {departmentId && <RequestMapLinks maps={requestFormMaps(actor, id, process.version)} />}
    </header>
    {managerName || responderName
      ? <RequestForm key={`${actor.id}:${id}`} processId={id} version={process.version} requestKey={randomUUID()} requesterId={actor.id}
          origin={from === "home" ? { from } : desk?.origin} definition={process.definition}
          hrReviewerName={process.hrReviewerName} managerName={managerName} responderName={responderName} />
      : <section className="panel content-panel narrow-panel" aria-label="Form preview">
          <p className="notice">{service ? "No other responder is available. Ask the form owner to publish a responder or backup." :
            "Preview only. Ask HR to assign you a manager to submit requests."}</p>
          <RequestPreview definition={process.definition} hrReviewerName={process.hrReviewerName} />
        </section>}
    <a className="text-link intake-export" href={`/processes/${id}/export`}>Download form definition (JSON)</a>
  </Shell>;
}
