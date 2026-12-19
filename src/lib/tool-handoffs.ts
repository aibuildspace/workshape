import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { financeDepartments, requestSpend, spendInput, validateSpendRequest } from "./finance";
import { actionAssignees, actionInput, createTeamAction, teamToolScope } from "./team-tools";
import { teamActionHref } from "./team-views";
import { responderIncident, WorkflowError } from "./workflow";

const source = z.strictObject({ kind: z.enum(["incident", "stock"]), domainId: z.uuid(), id: z.uuid(),
  version: z.number().int().positive() });
const fields = z.union([actionInput.strict(), spendInput.extend({ financeId: z.uuid() }).strict()]);
export const handoffCommand = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("review"), source, reviewId: z.uuid().nullable(), fields }),
  z.strictObject({ operation: z.enum(["confirm", "discard"]), source, reviewId: z.uuid() }),
]);
export type HandoffSource = z.infer<typeof source>;
type Review = { reviewId: string; version: number; fields: z.infer<typeof fields> };
export type HandoffState = { draft?: Review; href?: string };
type Row = { id: string; reviewId: string; version: number; fields: string | null;
  actionId: string | null; spendId: string | null; financeId: string | null; period: string | null };
const unavailable = () => new WorkflowError("This handoff is unavailable or you no longer have access.", 404);
const changed = () => new WorkflowError("This draft changed. Reload to review the saved version.", 409);
const stale = () => new WorkflowError("The source changed. Reload and review the current details before continuing.", 409);

function current(actor: Actor) {
  const user = accountById(actor.id);
  if (!user) throw unavailable();
  return user;
}

function destinations(user: Actor) {
  const installed = new Set(db().prepare("SELECT domain_id FROM module_tools WHERE tool_id = 'finance-spend-tool'")
    .all().map(r => r.domain_id));
  return financeDepartments(user).filter(d => installed.has(d.id));
}

const selectRows = `SELECT COALESCE(h.case_id, h.item_id) AS id, h.review_id AS reviewId, h.source_version AS version,
  h.fields, h.action_id AS actionId, h.spend_id AS spendId, s.domain_id AS financeId, s.period
  FROM team_handoffs h LEFT JOIN finance_spend s ON s.id = h.spend_id
  WHERE h.domain_id = ? AND h.created_by = ?`;

function link(domainId: string, row: Row) {
  if (row.actionId) return teamActionHref(domainId, row.actionId);
  if (row.spendId) return `/finance/${row.financeId}?view=spend&period=${row.period}#spend-${row.spendId}`;
}

function state(domainId: string, rows: Row[], allowed?: Set<string>) {
  const result: Record<string, HandoffState> = {};
  for (const row of rows) {
    if (row.financeId && !allowed?.has(row.financeId)) continue;
    const entry = result[row.id] ??= {};
    if (row.fields) {
      const data = fields.parse(JSON.parse(row.fields));
      // A draft belongs only to its author. Revoke the destination reference if Finance access changes.
      if ("financeId" in data && !allowed?.has(data.financeId)) data.financeId = "";
      entry.draft = { reviewId: row.reviewId, version: row.version, fields: data };
    } else entry.href ??= link(domainId, row);
  }
  return result;
}

export function incidentHandoff(actor: Actor, id: string) {
  const user = current(actor);
  const incident = responderIncident(user, id);
  if (!incident) return null;
  const { domainId, version, canAct } = incident;
  try {
    const domain = teamToolScope(user, domainId, "service-desk");
    teamToolScope(user, domainId, "action-tracker");
    const people = canAct ? actionAssignees(user, domainId).map(person => ({ ...person })) : [];
    const rows = db().prepare(selectRows + " AND h.case_id = ?" + (canAct ? "" : " AND h.action_id IS NOT NULL") +
      " ORDER BY h.updated_at DESC, h.rowid DESC")
      .all(domainId, user.id, id) as Row[];
    if (!canAct && !rows.length) return null;
    return { source: { kind: "incident", domainId, id, version } as const, choices: people, department: domain.name,
      saved: state(domainId, rows)[id] };
  } catch (error) {
    if (error instanceof WorkflowError && error.status === 404) return null;
    throw error;
  }
}

export function stockHandoffs(actor: Actor, domainId: string) {
  const user = current(actor);
  teamToolScope(user, domainId, "stock-control");
  const choices = destinations(user);
  const rows = db().prepare(selectRows + " AND h.item_id IS NOT NULL ORDER BY h.updated_at DESC, h.rowid DESC")
    .all(domainId, user.id) as Row[];
  return { choices, saved: state(domainId, rows, new Set(choices.map(d => d.id))) };
}

function checkSource(actor: Actor, origin: HandoffSource) {
  if (origin.kind === "incident") {
    const incident = responderIncident(actor, origin.id);
    if (!incident?.canAct || incident.domainId !== origin.domainId) throw unavailable();
    teamToolScope(actor, origin.domainId, "service-desk");
    teamToolScope(actor, origin.domainId, "action-tracker");
    if (incident.version !== origin.version) throw stale();
  } else {
    teamToolScope(actor, origin.domainId, "stock-control");
    const item = db().prepare("SELECT revision, quantity <= reorder_level AS low FROM team_stock_items WHERE domain_id = ? AND id = ?")
      .get(origin.domainId, origin.id);
    if (!item) throw unavailable();
    if (!item.low || item.revision !== origin.version) throw stale();
  }
}

export function changeHandoff(actor: Actor, raw: unknown): HandoffState {
  const parsed = handoffCommand.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the draft fields, amounts and dates.");
  const input = parsed.data, { source: origin } = input;
  const { domainId, id, version } = origin;
  const incident = origin.kind === "incident";
  return transaction(() => {
    const user = current(actor);
    checkSource(user, origin);
    const existing = db().prepare(selectRows + (incident ? " AND h.case_id = ?" : " AND h.item_id = ?") +
      (input.reviewId ? " AND h.review_id = ?" : " AND h.fields IS NOT NULL"))
      .get(domainId, user.id, id, ...(input.reviewId ? [input.reviewId] : [])) as Row | undefined;
    if ((existing?.reviewId ?? null) !== input.reviewId) throw changed();
    if (existing && !existing.fields) {
      if (input.operation !== "confirm" || existing.version !== version) throw changed();
      if (existing.financeId && !destinations(user).some(d => d.id === existing.financeId)) throw unavailable();
      return { href: link(domainId, existing) };
    }
    if (input.operation === "discard") {
      db().prepare("DELETE FROM team_handoffs WHERE review_id = ? AND fields IS NOT NULL").run(input.reviewId);
      return {};
    }
    if (input.operation === "confirm" && existing?.version !== version) throw stale();
    const data = input.operation === "review" ? input.fields : fields.parse(JSON.parse(existing!.fields!));
    if ("financeId" in data) {
      if (incident || !destinations(user).some(d => d.id === data.financeId)) throw unavailable();
      validateSpendRequest(user, data.financeId, data);
    } else if (!incident || !actionAssignees(user, domainId).some(p => p.id === data.assigneeId)) {
      throw new WorkflowError("Choose a current member of the incident department.");
    }
    const at = new Date().toISOString();
    if (input.operation === "review") {
      const reviewId = randomUUID();
      if (existing) {
        db().prepare("UPDATE team_handoffs SET review_id = ?, source_version = ?, fields = ?, updated_at = ? WHERE review_id = ?")
          .run(reviewId, version, JSON.stringify(data), at, existing.reviewId);
      } else {
        db().prepare(`INSERT INTO team_handoffs (review_id, domain_id, created_by, case_id, item_id, source_version, fields, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(reviewId, domainId, user.id, incident ? id : null, incident ? null : id, version, JSON.stringify(data), at);
      }
      return { draft: { reviewId, version, fields: data } };
    }
    // Confirmation accepts only the saved revision. No new destination fields can be substituted.
    const actionId = "assigneeId" in data ? createTeamAction(user, domainId, data).id : null;
    const spendId = "financeId" in data ? requestSpend(user, data.financeId, data) : null;
    db().prepare("UPDATE team_handoffs SET fields = NULL, updated_at = ?, action_id = ?, spend_id = ? WHERE review_id = ?")
      .run(at, actionId, spendId, input.reviewId);
    return { href: link(domainId, db().prepare(selectRows + " AND h.review_id = ?").get(domainId, user.id, input.reviewId) as Row) };
  });
}
