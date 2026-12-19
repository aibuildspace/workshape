import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { serviceUrgencies } from "./process";
import { serviceTemplateId } from "./process-templates";
import { teamToolScope, workDate } from "./team-tools";
import { operationsToolIds, type OperationsToolId } from "./tool-adapters";
import { listCases, serviceResponderName, statuses, WorkflowError } from "./workflow";

const unavailable = () => new WorkflowError("This tool or record is unavailable or you do not have access.", 404);
const conflict = () => new WorkflowError("This record changed. Refresh and check its current status before trying again.", 409);

function access(actor: Actor, domainId: string, toolId: OperationsToolId, manage = false) {
  if (!z.uuid().safeParse(domainId).success || !operationsToolIds.includes(toolId)) throw unavailable();
  const current = accountById(actor.id);
  if (!current) throw unavailable();
  return { current, domain: teamToolScope(current, domainId, toolId, manage) };
}

function serviceDesk(actor: Actor, domainId: string) {
  const form = db().prepare(`SELECT id, published_version AS version, owner_id AS ownerId FROM processes
    WHERE domain_id = ? AND template_id = ? AND uninstalled_at IS NULL`).get(domainId, serviceTemplateId) as
    { id: string; version: number | null; ownerId: string } | undefined;
  const intake = form?.version && serviceResponderName(actor, form.id, form.version) ?
    `/processes/${form.id}/request` : null;
  const owner = actor.role === "function_owner";
  const setup = intake ? null : form ? {
    message: form.version ? "A different responder is needed before you can submit a request." :
      "A function owner needs to publish the Service requests form before intake can start.",
    href: owner || form.ownerId === actor.id ? `/processes/${form.id}/edit` : null,
    label: "Review form and routing",
  } : {
    message: "New requests need an installed and published Service requests form in this department.",
    href: owner ? `/processes/new?template=${serviceTemplateId}&module=${domainId}` : null,
    label: "Set up Service requests",
  };
  // The app continues to govern visibility and actions, including when intake is paused.
  const cases = listCases(actor, true, domainId).flatMap((row) => row.service ? [{
    id: row.id, ...row.service, status: row.status, label: statuses[row.status], isRequester: row.isRequester,
    needsAction: row.needsAction, requesterName: row.requesterName, assignedName: row.assignedName, updatedAt: row.updatedAt,
  }] : []).sort((a, b) => serviceUrgencies.indexOf(b.urgency) - serviceUrgencies.indexOf(a.urgency) ||
    a.updatedAt.localeCompare(b.updatedAt));
  return { intake, setup, cases };
}

type Asset = { id: string; name: string; tag: string; location: string; status: "available" | "issued" | "retired";
  holder: string | null; dueDate: string | null; revision: number };
type Supplier = { id: string; name: string; category: string; contact: string; status: "active" | "archived";
  reviewDate: string; revision: number };
type History = { actor: string; kind: string; note: string; at: string };

function history(domainId: string, toolId: "asset-register" | "supplier-directory") {
  const join = toolId === "asset-register" ? "team_assets r ON r.id = e.asset_id" : "team_suppliers r ON r.id = e.supplier_id";
  const events = db().prepare(`SELECT r.id, u.name AS actor, e.kind, e.note, e.created_at AS at
    FROM team_resource_events e JOIN users u ON u.id = e.actor_id JOIN ${join}
    WHERE r.domain_id = ? ORDER BY e.id DESC`).all(domainId) as (History & { id: string })[];
  const byRecord = new Map<string, History[]>();
  for (const { id, ...event } of events) {
    const entries = byRecord.get(id) ?? [];
    entries.push(event);
    byRecord.set(id, entries);
  }
  return byRecord;
}

export function operationsWorkspace(actor: Actor, domainId: string, toolId: OperationsToolId) {
  const { current, domain } = access(actor, domainId, toolId);
  if (toolId === "service-desk") return { toolId, domain, ...serviceDesk(current, domainId) } as const;
  const today = workDate();
  const events = history(domainId, toolId);
  if (toolId === "asset-register") {
    const people = domain.canManage ? db().prepare(`SELECT u.id, u.name FROM users u
      JOIN domain_memberships m ON m.user_id = u.id WHERE m.domain_id = ? ORDER BY u.name, u.id`)
      .all(domainId) as { id: string; name: string }[] : [];
    const assets = db().prepare(`SELECT a.id, a.name, a.tag, a.location, a.status, u.name AS holder, a.due_date AS dueDate, a.revision
      FROM team_assets a LEFT JOIN users u ON u.id = a.holder_id WHERE a.domain_id = ?
      ORDER BY a.status = 'retired', a.due_date IS NULL, a.due_date, a.tag`).all(domainId) as Asset[];
    return { toolId, domain, today, people, assets: assets.map((row) => ({ ...row, events: events.get(row.id) ?? [] })) } as const;
  }
  const suppliers = db().prepare(`SELECT id, name, category, contact, status, review_date AS reviewDate, revision
    FROM team_suppliers WHERE domain_id = ? ORDER BY status, review_date, name`).all(domainId) as Supplier[];
  return { toolId, domain, today, suppliers: suppliers.map((row) => ({ ...row, events: events.get(row.id) ?? [] })) } as const;
}

const target = { id: z.uuid(), expectedRevision: z.number().int().positive() };
const name = z.string().trim().min(2).max(120);
const reason = z.string().trim().min(2).max(500);
const assetDetails = { name, location: z.string().trim().min(1).max(120) };
const supplierDetails = { category: z.string().trim().min(1).max(80), contact: z.string().trim().min(2).max(160) };
const assetChange = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("register"), ...assetDetails, tag: z.string().trim().min(1).max(48) }),
  z.strictObject({ operation: z.literal("edit-asset"), ...target, ...assetDetails }),
  z.strictObject({ operation: z.literal("issue"), ...target, holderId: z.uuid(), dueDate: z.iso.date() }),
  z.strictObject({ operation: z.enum(["return", "retire", "restore-asset"]), ...target, reason }),
]);
const supplierChange = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("add-supplier"), name, ...supplierDetails, reviewDate: z.iso.date() }),
  z.strictObject({ operation: z.literal("edit-supplier"), ...target, ...supplierDetails }),
  z.strictObject({ operation: z.literal("review"), ...target, reason, reviewDate: z.iso.date() }),
  z.strictObject({ operation: z.enum(["archive", "restore-supplier"]), ...target, reason }),
]);
export const resourceChange = z.union([
  assetChange.transform((input) => ({ toolId: "asset-register" as const, input })),
  supplierChange.transform((input) => ({ toolId: "supplier-directory" as const, input })),
]);
export type ResourceOperation = z.infer<typeof resourceChange>["input"]["operation"];

function changeAsset(domainId: string, input: z.infer<typeof assetChange>) {
  if (input.operation === "register") {
    const id = randomUUID();
    const saved = db().prepare(`INSERT INTO team_assets (id, domain_id, tag, name, location, status)
      VALUES (?, ?, ?, ?, ?, 'available') ON CONFLICT(domain_id, tag) DO NOTHING`)
      .run(id, domainId, input.tag, input.name, input.location);
    if (!saved.changes) throw new WorkflowError("This asset tag is already registered in this department.", 409);
    return { id, kind: "Registered", note: `${input.tag} · ${input.name} · ${input.location}` };
  }
  const { id, expectedRevision, operation } = input;
  const asset = db().prepare("SELECT status, revision FROM team_assets WHERE domain_id = ? AND id = ?")
    .get(domainId, id) as Pick<Asset, "status" | "revision"> | undefined;
  if (!asset) throw unavailable();
  if (asset.revision !== expectedRevision) throw conflict();
  if (operation === "edit-asset") {
    if (asset.status === "retired") throw conflict();
    db().prepare("UPDATE team_assets SET name = ?, location = ?, revision = revision + 1 WHERE id = ?")
      .run(input.name, input.location, id);
    return { id, kind: "Updated", note: `${input.name} · ${input.location}` };
  }
  if (operation === "issue") {
    if (asset.status !== "available") throw conflict();
    if (input.dueDate < workDate()) throw new WorkflowError("Choose a return date of today or later.");
    const person = db().prepare(`SELECT u.name FROM users u JOIN domain_memberships m ON m.user_id = u.id
      WHERE m.domain_id = ? AND m.user_id = ?`).get(domainId, input.holderId);
    if (!person) throw new WorkflowError("Choose a current department member.");
    db().prepare("UPDATE team_assets SET status = 'issued', holder_id = ?, due_date = ?, revision = revision + 1 WHERE id = ?")
      .run(input.holderId, input.dueDate, id);
    return { id, kind: "Issued", note: `${person.name} · Due ${input.dueDate}` };
  }
  const [from, to, kind] = {
    return: ["issued", "available", "Returned"], retire: ["available", "retired", "Retired"],
    "restore-asset": ["retired", "available", "Restored"],
  }[operation];
  if (asset.status !== from) throw conflict();
  db().prepare("UPDATE team_assets SET status = ?, holder_id = NULL, due_date = NULL, revision = revision + 1 WHERE id = ?")
    .run(to, id);
  return { id, kind, note: input.reason };
}

function changeSupplier(domainId: string, input: z.infer<typeof supplierChange>) {
  if (input.operation === "add-supplier") {
    const id = randomUUID();
    const saved = db().prepare(`INSERT INTO team_suppliers (id, domain_id, name, category, contact, review_date, status)
      VALUES (?, ?, ?, ?, ?, ?, 'active') ON CONFLICT(domain_id, name) DO NOTHING`)
      .run(id, domainId, input.name, input.category, input.contact, input.reviewDate);
    if (!saved.changes) throw new WorkflowError("This supplier is already listed in this department.", 409);
    return { id, kind: "Added", note: `${input.category} · ${input.contact} · Review ${input.reviewDate}` };
  }
  const { id, expectedRevision, operation } = input;
  const supplier = db().prepare("SELECT status, revision FROM team_suppliers WHERE domain_id = ? AND id = ?")
    .get(domainId, id) as Pick<Supplier, "status" | "revision"> | undefined;
  if (!supplier) throw unavailable();
  if (supplier.revision !== expectedRevision || supplier.status !== (operation === "restore-supplier" ? "archived" : "active"))
    throw conflict();
  if (operation === "edit-supplier") {
    db().prepare("UPDATE team_suppliers SET category = ?, contact = ?, revision = revision + 1 WHERE id = ?")
      .run(input.category, input.contact, id);
    return { id, kind: "Updated", note: `${input.category} · ${input.contact}` };
  }
  if (operation === "review") {
    if (input.reviewDate <= workDate()) throw new WorkflowError("Choose a future date for the next review.");
    db().prepare("UPDATE team_suppliers SET review_date = ?, revision = revision + 1 WHERE id = ?").run(input.reviewDate, id);
    return { id, kind: "Reviewed", note: `${input.reason} · Next review ${input.reviewDate}` };
  }
  const archive = operation === "archive";
  db().prepare("UPDATE team_suppliers SET status = ?, revision = revision + 1 WHERE id = ?").run(archive ? "archived" : "active", id);
  return { id, kind: archive ? "Archived" : "Restored", note: input.reason };
}

export function saveResourceChange(actor: Actor, domainId: string, raw: unknown) {
  const parsed = resourceChange.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the required fields, dates and text lengths.");
  const { toolId, input } = parsed.data;
  return transaction(() => {
    const { current } = access(actor, domainId, toolId, true);
    const asset = toolId === "asset-register";
    const event = asset ? changeAsset(domainId, input) : changeSupplier(domainId, input);
    db().prepare(`INSERT INTO team_resource_events (asset_id, supplier_id, actor_id, kind, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(asset ? event.id : null, asset ? null : event.id,
      current.id, event.kind, event.note, new Date().toISOString());
    return { id: event.id };
  });
}
