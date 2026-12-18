import Link from "next/link";
import { redirect } from "next/navigation";
import { LibraryNav } from "@/components/library-nav";
import { Shell } from "@/components/shell";
import { TemplateCatalog } from "@/components/template-catalog";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { departmentSettingsHref } from "@/lib/department-navigation";
import { listModules } from "@/lib/module-setup";
import { requireActor } from "@/lib/web-auth";
import { appTemplateInstallations, canManageDomain } from "@/lib/workflow";

export default async function TemplatesPage({ searchParams }: PageProps<"/templates">) {
  const actor = await requireActor();
  const { module: selectedModule, from } = await searchParams;
  const departments = listModules(actor).filter((department) => canManageDomain(actor, department.id));
  const department = departments.find((item) => item.id === selectedModule);
  if (department) redirect(departmentSettingsHref(department.id, from === "library" ? "tools" : "forms"));

  const initialCategory = from === "library" ? "library" : "apps";
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading catalog-heading">
      <h1>Templates</h1>
      <Link className="button button-secondary" href="/modules">Browse departments</Link>
    </header>
    <LibraryNav section="templates" />
    <TemplateCatalog departments={departments.map(({ id, name }) => ({ id, name }))}
      installations={appTemplateInstallations(actor)} canInstall={actor.role === "function_owner"}
      aiAvailable={aiProviderAvailable()} initialCategory={initialCategory} />
  </Shell>;
}
