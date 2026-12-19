import Link from "next/link";
import { withDepartmentContext } from "@/lib/department-navigation";
import { OrganisationChart } from "@/components/organisation-chart";
import { Shell } from "@/components/shell";
import { modulePlacements } from "@/lib/module-setup";
import { organisationChart } from "@/lib/organisation";
import { toolBack } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";

export default async function OrganisationChartPage({ searchParams }: PageProps<"/tools/organisation-chart">) {
  const actor = await requireActor();
  const tool = organisationChart(actor);
  const context = await searchParams;
  const { module } = context;
  const department = modulePlacements(actor).find((item) => item.id === module && item.toolIds.includes("organisation-chart"));
  const objectHref = department ? withDepartmentContext(`/objects/employees?module=${department.id}`, context) : "/objects/employees";
  const back = toolBack({ ...context, departmentView: context.departmentView ?? "library" }, department);
  return <Shell actor={actor} section={back.section}>
    <header className="workspace-heading"><div><Link className="text-link back-link" href={back.href}>← {back.label}</Link>
      <h1>{tool.name}</h1><p>{tool.description}</p></div></header>
    <p className="object-tool-relationship">Linked object: <Link href={objectHref}>{tool.objectName}</Link>. The chart reflects current reporting lines.</p>
    <OrganisationChart people={tool.people} objectHref={objectHref} />
  </Shell>;
}
