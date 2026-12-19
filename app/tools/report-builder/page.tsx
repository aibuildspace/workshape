import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, ChevronRight, FolderOpen, Plus } from "lucide-react";
import { Shell } from "@/components/shell";
import { ReportBuilder } from "@/components/report-builder";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { availableReportSources, listReports, openReport } from "@/lib/report-builder";
import { previewReport } from "@/lib/report-data";
import { initialDefinition, reportHref, reportPath } from "@/lib/report-fields";
import { reportBuilderEnabled } from "@/lib/report-settings";
import { toolBack } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";
import "./reports.css";

export default async function Builder({searchParams}:PageProps<"/tools/report-builder">) {
  const actor=await requireActor();
  if (!reportBuilderEnabled()) notFound();
  const query=await searchParams;
  const back=toolBack(query);
  const sources=availableReportSources(actor);
  let saved=null;
  try {
    if (query.report!==undefined) saved=openReport(actor,query.report);
  } catch(error) {
    if (error instanceof WorkflowError && error.status===404) notFound();
    throw error;
  }
  const result=previewReport(actor,saved?.definition ?? initialDefinition(sources[0]));
  const library=listReports(actor);
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading rb-heading">
      <div className="rb-path">
        <Link className="text-link" href={back.href}>Tools</Link>
        <ChevronRight size={16} aria-hidden="true"/>
        <h1>AI report builder</h1>
      </div>
      <div className="rb-actions">
        {library.length>0 && <details className="rb-library" key={saved?.id ?? "new"}>
          <summary className="button button-secondary">
            <FolderOpen aria-hidden="true" size={15}/>Saved reports ({library.length})<ChevronDown aria-hidden="true" size={14}/>
          </summary>
          <nav aria-label="Saved reports" className="panel">
            {library.map(item=><Link href={reportHref(item.id)} key={item.id} aria-current={item.id===saved?.id ? "page" : undefined}>
              <strong>{item.title}</strong>
              <small>{item.source.label} · {item.version===item.published ? "Published" : "Private"} · {item.creator}</small>
            </Link>)}
          </nav>
        </details>}
        {saved && <Link className="button button-secondary" href={reportPath}><Plus size={15}/>New report</Link>}
      </div>
    </header>
    <ReportBuilder key={[actor.id,saved?.id,saved?.version,saved?.revision,saved?.published].join("-")}
      saved={saved} initial={result} sources={sources} ai={aiProviderAvailable()} />
  </Shell>;
}
