import { accountById, requestManagerId, type Actor } from "./accounts";
import { isLifecycleCoordinator } from "./hr-lifecycle";
import { moduleDetail } from "./module-setup";
import { canUsePayroll } from "./payroll";
import { recruitmentAccessRole } from "./tool-roles";
import { processTitle } from "./process";
import { domainGrant, domainSettings, listAccounts, listEditableProcesses, WorkflowError } from "./workflow";

type AccessCheck = {
  action: string;
  result: "Allowed" | "Denied" | "Conditional";
  reason: string;
};

type ResourceAccess = {
  id: string;
  name: string;
  kind: string;
  href?: string;
  checks: AccessCheck[];
};

function check(action: string, allowed: boolean, allowedReason: string, deniedReason: string): AccessCheck {
  return { action, result: allowed ? "Allowed" : "Denied", reason: allowed ? allowedReason : deniedReason };
}

function unavailable() {
  return new WorkflowError("This access review is unavailable.", 404);
}

export function resourcePermissions(viewer: Actor, departmentId: string, personId = viewer.id) {
  const department = domainSettings(viewer, departmentId, "admin");
  const viewerIsOwner = viewer.role === "function_owner";
  const people = viewerIsOwner ? listAccounts(viewer).map(({ id, name }) => ({ id, name })) :
    department.members.map(({ userId, name }) => ({ id: userId, name }));
  if (!people.some((person) => person.id === personId)) throw unavailable();
  const subject = accountById(personId);
  if (!subject) throw unavailable();

  const catalog = moduleDetail(viewer, departmentId);
  const grant = domainGrant(subject, departmentId);
  const membership = subject.role === "function_owner" ? "Function owner" :
    grant?.role === "admin" ? "Department admin" : grant ? "Department member" : "No department membership";
  const subjectIsOwner = subject.role === "function_owner";
  const canManage = grant?.role === "admin";
  const canRead = Boolean(grant);
  const workspaceOwnerRequired = "Requires the HR function owner role.";
  const adminRequired = "Requires department admin or HR function owner.";
  const memberRequired = "Requires department membership or HR function ownership.";
  const memberReason = `Granted by ${membership.toLowerCase()} access.`;
  const ownerReason = "Granted by the HR function owner role.";
  const manage = (action: string) => check(action, canManage, memberReason, adminRequired);
  const member = (action: string) => check(action, canRead, memberReason, memberRequired);
  const owner = (action: string) => check(action, subjectIsOwner, ownerReason, workspaceOwnerRequired);
  const conditional = (action: string, eligible: boolean, reason: string, deniedReason = memberRequired): AccessCheck => eligible ?
    { action, result: "Conditional", reason } : { action, result: "Denied", reason: deniedReason };

  const departmentHref = `/modules/${departmentId}`;
  const resources: ResourceAccess[] = [{
    id: "department-settings",
    name: "Department settings",
    kind: "Department",
    checks: [
      manage("Manage department roles and membership"),
      manage("Manage library placement and resource links"),
      check("Organize apps owned by others", Boolean(grant?.canOrganizeApps),
        canManage ? memberReason : "Granted by the department’s Organize apps setting.",
        "Requires an Organize apps grant or department admin access."),
      owner("Install or uninstall app templates"),
    ],
  }, {
    id: "process-maps",
    name: "Process maps",
    kind: "Department",
    href: `${departmentHref}?view=processes`,
    checks: [
      member("Read and edit process maps"),
      manage("Approve maps for department AI context"),
      conditional("Link a handoff to another department", canManage,
        "Department admins can link from here when they can also read the target process map.", adminRequired),
    ],
  }];

  if (catalog.apps.length) {
    const editable = new Set(listEditableProcesses(subject).map((app) => app.id));
    const hasManager = Boolean(requestManagerId(subject));
    for (const app of catalog.apps) {
      const published = app.version !== null;
      const canEdit = editable.has(app.id);
      const editReason = subjectIsOwner ? ownerReason : "Granted by app ownership.";
      const editRequired = "Requires app ownership or the HR function owner role.";
      resources.push({
        id: `app-${app.id}`,
        name: processTitle(app.name),
        kind: published ? `App · Published v${app.version}` : "App · Draft",
        href: app.canEdit ? `/processes/${app.id}/edit` : published ? `/processes/${app.id}/request` : undefined,
        checks: [
          check("Open the request form", published, "Published forms are visible to signed-in users.", "A function owner must publish this app."),
          check("Submit a request", published && hasManager, "The app is published and the account has an assigned manager.",
            published ? "The account needs an assigned manager." : "The app needs a published form."),
          check("Read and edit the draft", canEdit, editReason, editRequired),
          conditional("Change outgoing app links", canEdit && published,
            "The app owner or function owner can link to another published app.", canEdit ? "Both apps must be published." : editRequired),
          conditional("Move this app", canEdit || Boolean(grant?.canOrganizeApps),
            canEdit ? "App editors can move this app to an existing department." :
              "An Organize apps grant is required in the destination department too.",
            "Requires app edit access or an Organize apps grant here."),
          owner("Publish a valid draft"),
        ],
      });
    }
  }

  const tools = new Set(catalog.tools.map((tool) => tool.id));
  const objects = new Set(catalog.objects.map((object) => object.id));
  if (tools.has("recruitment")) resources.push({
    id: "recruitment", name: "Recruitment and candidates", kind: "Library", href: `/recruitment/${departmentId}`,
    checks: [check("Import and screen candidates; edit role and design drafts", ["administrator", "recruiter"].includes(recruitmentAccessRole(subject, departmentId) ?? ""),
      "Granted by the Administrator or Recruiter tool role.", "Requires the Administrator or Recruiter tool role."),
      conditional("Read assigned candidates and CVs; record manager feedback", recruitmentAccessRole(subject, departmentId) === "hiring_manager",
        "Only candidates sent to this account are readable. Only a pending assigned review accepts feedback.", "Requires the Hiring manager tool role and a recorded candidate assignment."),
      check("Manage Recruitment team access", recruitmentAccessRole(subject, departmentId) === "administrator", "Granted by the Administrator tool role.", "Requires the Administrator tool role."),
      owner("Publish careers designs and roles, or close applications")],
  });

  if (tools.has("action-tracker")) resources.push({
    id: "action-tracker", name: "Action tracker", kind: "Library", href: `/team/${departmentId}?view=actions`,
    checks: [
      member("Read and create actions"),
      conditional("Complete an open action", canRead, canManage ?
        "Department admins can complete open actions." : "The current assignee can complete their open action."),
      manage("Reassign or reopen actions"),
    ],
  });

  const registry = tools.has("document-registry");
  if (registry || tools.has("document-review")) resources.push({
    id: "documents", name: "Documents", kind: registry && tools.has("document-review") ? "Document review and registry" :
      registry ? "Document registry" : "Document review",
    href: `/team/${departmentId}?view=${registry ? "registry" : "documents"}`,
    checks: [
      member("Read and download documents"),
      member("Upload a document and comment on active versions"),
      conditional("Upload a replacement version", canRead,
        "The creator, document owner, or department admin can replace a reviewed version on an active record."),
      manage("Approve or return the current pending version"),
      ...(registry ? [member("Export registry metadata"), manage("Archive or restore eligible registry records")] : []),
    ],
  });

  if (tools.has("finance-actuals")) resources.push({
    id: "finance", name: "Finance records", kind: "Library", href: `/finance/${departmentId}`,
    checks: [
      member("Read ledger, plan, spend, and close records"),
      member("Create plan drafts and submit spend requests"),
      manage("Import ledger data, approve plans, decide spend, and sign off periods"),
    ],
  });

  if (tools.has("finance-actuals")) resources.push({
    id: "payroll-payments", name: "Payroll payments", kind: "Library", href: `/finance/${departmentId}/payroll`,
    checks: [manage("Read payroll batches sent to this Finance department"),
      conditional("Approve or record a payroll payment", canManage,
        "Finance administrators can act on an eligible batch they did not create, last edit, or send.", adminRequired)],
  });

  if (tools.has("payroll-handoff")) resources.push({
    id: "payroll-handoff", name: "Payroll", kind: "Library", href: `/payroll/${departmentId}`,
    checks: [check("Read, prepare, and send payroll batches", canUsePayroll(subject, departmentId),
      "Granted by Payroll access.", "Requires a function owner or an HR department administrator."),
      owner("Choose the Finance destination and reviewer")],
  });

  if (tools.has("employee-lifecycle")) {
    const coordinator = isLifecycleCoordinator(subject, grant);
    resources.push({
      id: "employee-lifecycle", name: "Onboarding and offboarding", kind: "Library", href: `/hr/${departmentId}`,
      checks: [
        check("Read, create, and manage transition plans", coordinator, "Granted by HR coordination access.",
          "Requires the HR function owner or an HR account with department admin access."),
        conditional("Open and complete an assigned transition task", canRead,
          "A current assignee can open their own task and complete it while the plan is open."),
      ],
    });
  }

  if (objects.has("employees") || tools.has("organisation-chart")) resources.push({
    id: "directory", name: "Employee directory", kind: "Library",
    href: objects.has("employees") ? `/objects/employees?module=${departmentId}` : `/tools/organisation-chart?module=${departmentId}`,
    checks: [
      check("View active people and reporting lines", true, "The directory is available to signed-in users.", ""),
      owner("See account email addresses and manage directory records"),
    ],
  });

  for (const agent of catalog.agents) {
    resources.push({
      id: `agent-${agent.id}`, name: agent.name, kind: agent.status === "active" ? "Agent · Active" : "Agent · Draft",
      href: `/agents/${agent.id}`,
      checks: [
        member("Open the agent and read its records"),
        check("Upload sources and run the agent", canRead && agent.status === "active", memberReason,
          canRead ? "A department admin must activate this agent first." : memberRequired),
        manage("Configure the agent and review proposals"),
      ],
    });
  }

  resources.push({
    id: "case-records", name: "Case records", kind: "Cases",
    checks: [
      { action: "Read a case", result: "Conditional",
        reason: "Access follows the recorded requester and reviewers, or an active review delegation for that case." },
      { action: "Take a case action", result: "Conditional",
        reason: "The current assignee can take the actions available in the case’s current state." },
    ],
  });

  return {
    department: { id: department.id, name: department.name },
    people, subject: { id: subject.id, name: subject.name, role: subject.role, membership },
    resources,
  };
}
