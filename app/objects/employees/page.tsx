import Link from "next/link";
import { departmentBackHref, departmentBackLabel, departmentContext, withDepartmentContext } from "@/lib/department-navigation";
import { AccountForm } from "@/components/account-form";
import { DirectoryAddForm } from "@/components/directory-add-form";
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
      <h1>{object.name}</h1><p>{object.description}</p></div></header>
    <p className="object-tool-relationship">Used by <Link href={toolHref}>Organisation chart</Link>. Team labels describe people in the directory and do not assign Workshape department access. Reporting changes affect future requests; existing case assignments stay recorded.</p>
    {object.canManage && <div className="employee-add-options"><details className="panel employee-add-account"><summary>Add a directory person</summary>
      <p className="muted">Add someone to the organisation chart without giving them a Workshape account or case access.</p>
      <DirectoryAddForm managers={object.people.filter((person) => person.isManager && !person.archived)
        .map((person) => ({ id: person.id, name: person.name }))} />
    </details><details className="panel employee-add-account"><summary>Add a Workshape account</summary>
      <p className="muted">Account holders can sign in. Choose the appropriate role and manager for request routing.</p>
      <AccountForm managers={object.people.filter((person) => person.role === "manager" && person.email)
        .map((person) => ({ id: person.id, name: person.name, email: person.email! }))} />
    </details></div>}
    <EmployeeDirectory key={`${selectedId ?? "none"}:${object.people.find((item) => item.id === selectedId)?.revision ?? 0}`}
      people={object.people} canManage={object.canManage} selectedId={selectedId ?? null} history={history} moduleId={department?.id}
      departmentContext={department ? departmentContext(context) : undefined} />
  </Shell>;
}
