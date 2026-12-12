import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { TemplateDialog } from "@/components/template-dialog";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { listModules } from "@/lib/module-setup";
import { requireActor } from "@/lib/web-auth";
import { appTemplateInstallations, canManageDomain } from "@/lib/workflow";

export default async function TemplatesPage({ searchParams }: PageProps<"/templates">) {
  const actor = await requireActor();
  const { module: selectedModule, from } = await searchParams;
  const departments = listModules(actor).filter((department) => canManageDomain(actor, department.id));
  const department = departments.find((item) => item.id === selectedModule);
  if (department) redirect(`${department.href}?templates=open${from === "library" ? "&view=library" : ""}`);

  const initialCategory = from === "library" ? "library" : "apps";
  return <Shell actor={actor} section="templates">
    <header className="workspace-heading">
      <h1>Departments</h1>
      <div className="button-group">
        <Link className="button button-secondary" href="/modules">Browse departments</Link>
        <TemplateDialog departments={departments.map(({ id, name }) => ({ id, name }))}
          installations={appTemplateInstallations(actor)} canInstall={actor.role === "function_owner"}
          aiAvailable={aiProviderAvailable()} initialCategory={initialCategory} initiallyOpen />
      </div>
    </header>
  </Shell>;
}
