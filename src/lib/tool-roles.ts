import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { domainGrant, WorkflowError } from "./workflow";

import { recruitmentToolRoles, type RecruitmentToolRole } from "./tool-role-definitions";
export { recruitmentToolRoles, toolRoleTemplates, type RecruitmentToolRole } from "./tool-role-definitions";

export function recruitmentAccessRole(actor: Actor, domainId: string): RecruitmentToolRole | null {
  if (!db().prepare("SELECT 1 FROM module_tools WHERE domain_id = ? AND tool_id = 'recruitment'").get(domainId)) return null;
  if (actor.role === "function_owner") return "administrator";
  const grant = domainGrant(actor, domainId);
  if (!grant) return null;
  const assigned = db().prepare(`SELECT role_key FROM tool_memberships WHERE domain_id = ? AND tool_id = 'recruitment' AND user_id = ?`)
    .get(domainId, actor.id) as { role_key: RecruitmentToolRole | null } | undefined;
  if (assigned) return assigned.role_key && Object.hasOwn(recruitmentToolRoles, assigned.role_key) ? assigned.role_key : null;
  // Preserve access for existing HR department administrators on upgrade.
  return actor.role === "hr" && grant.role === "admin" ? "administrator" : null;
}
export function requireRecruitmentAdmin(actor: Actor, domainId: string) {
  if (recruitmentAccessRole(actor, domainId) !== "administrator") throw new WorkflowError("Recruitment access settings are unavailable.", 404);
}
export function recruitmentTeam(actor: Actor, domainId: string) {
  requireRecruitmentAdmin(actor, domainId);
  const people = db().prepare(`SELECT u.id, u.name, u.role, m.role AS departmentRole, t.role_key AS assignedRole,
    t.revision FROM users u JOIN domain_memberships m ON m.user_id = u.id AND m.domain_id = ?
    LEFT JOIN tool_memberships t ON t.user_id = u.id AND t.domain_id = m.domain_id AND t.tool_id = 'recruitment'
    ORDER BY u.name, u.id`).all(domainId) as { id: string; name: string; role: string; departmentRole: string;
      assignedRole: RecruitmentToolRole | null; revision: number | null }[];
  return people.map((person) => ({ id: person.id, name: person.name, revision: person.revision ?? 0,
    role: person.role === "function_owner" ? "administrator" as const : person.revision !== null ? person.assignedRole :
      person.role === "hr" && person.departmentRole === "admin" ? "administrator" as const : null,
    inherited: person.role === "function_owner" || person.revision === null && person.role === "hr" && person.departmentRole === "admin" }));
}
export function setRecruitmentToolRole(actor: Actor, domainId: string, raw: unknown) {
  const parsed = z.object({ userId: z.uuid(), role: z.enum(["administrator", "recruiter", "hiring_manager"]).nullable(),
    revision: z.number().int().nonnegative() }).strict().safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose a department member and a supported recruitment role.");
  return transaction(() => {
    requireRecruitmentAdmin(actor, domainId);
    const { userId, role, revision } = parsed.data;
    const member = db().prepare(`SELECT u.role FROM users u JOIN domain_memberships m ON m.user_id = u.id
      WHERE m.domain_id = ? AND u.id = ?`).get(domainId, userId) as { role: string } | undefined;
    if (!member || member.role === "function_owner") throw new WorkflowError("Choose a current department member. Function owner access is inherited.");
    const current = db().prepare(`SELECT revision FROM tool_memberships WHERE domain_id = ? AND tool_id = 'recruitment' AND user_id = ?`)
      .get(domainId, userId) as { revision: number } | undefined;
    if ((current?.revision ?? 0) !== revision) throw new WorkflowError("This tool role changed. Reload before saving.", 409);
    db().prepare(`INSERT INTO tool_memberships (domain_id, tool_id, user_id, role_key, revision, assigned_by, assigned_at)
      VALUES (?, 'recruitment', ?, ?, 1, ?, ?) ON CONFLICT(domain_id, tool_id, user_id) DO UPDATE SET
      role_key = excluded.role_key, revision = tool_memberships.revision + 1, assigned_by = excluded.assigned_by, assigned_at = excluded.assigned_at`)
      .run(domainId, userId, role, actor.id, new Date().toISOString());
    db().prepare(`INSERT INTO tool_membership_events (domain_id, tool_id, user_id, role_key, actor_id, created_at)
      VALUES (?, 'recruitment', ?, ?, ?, ?)`).run(domainId, userId, role, actor.id, new Date().toISOString());
  });
}
