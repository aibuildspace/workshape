import Link from "next/link";
import { Network } from "lucide-react";
import { departmentBackHref, departmentBackLabel, departmentContext, withDepartmentContext } from "@/lib/department-navigation";
import { EmployeeAddActions } from "@/components/employee-add-actions";
import { EmployeeDirectory } from "@/components/employee-directory";
import { Shell } from "@/components/shell";
import { modulePlacements } from "@/lib/module-setup";
import { employeeList, employeeRecordHistory } from "@/lib/organisation";
import { requireActor } from "@/lib/web-auth";

export default async function EmployeeListPage({ searchParams }: PageProps<"/objects/employees">) {
  const actor = await requireActor();
  const object = employeeList(actor);
  const context = await searchParams;
  const { person, module } = context;
  const department = modulePlacements(actor).find((item) => item.id === module && item.objectIds.includes("employees"));
  const toolHref = department?.toolIds.includes("organisation-chart") ?
    withDepartmentContext(`/tools/organisation-chart?module=${department.id}`, context) : "/tools/organisation-chart";
  const selectedId = typeof person === "string" && object.people.some((item) => item.id === person) ? person : object.people[0]?.id;
  const history = object.canManage && selectedId ? employeeRecordHistory(actor, selectedId) : [];
  return <Shell actor={actor} section={department ? "modules" : "objects"}>
    <header className="workspace-heading"><div><Link className="text-link back-link" href={department ? departmentBackHref(department.id, "library", context) : "/objects"}>
      ← {department ? departmentBackLabel(context, department.name) : "Objects"}</Link>
      <h1>{object.name}</h1><p>{object.description}</p></div>
      <div className="employee-add-options">
        <Link className="button button-secondary" href={toolHref}><Network size={16} aria-hidden="true" />Organisation chart</Link>
        {object.canManage && <EmployeeAddActions teams={object.teams}
          managers={object.people.filter(person => person.isManager && !person.archived)
            .map(({id, name, email}) => ({id, name, email}))} />}
      </div>
    </header>
    <EmployeeDirectory
      people={object.people} teams={object.teams} canManage={object.canManage} selectedId={selectedId ?? null} history={history} moduleId={department?.id}
      departmentContext={department ? departmentContext(context) : undefined} />
  </Shell>;
}
