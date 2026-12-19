import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { teamToolScope, workDate } from "./team-tools";
import { teamToolHref } from "./team-views";
import { stockHandoffs } from "./tool-handoffs";
import { worksheetText, workspaceSkill } from "./workspace-skills";
import { workplaceToolIds, type WorkplaceToolId } from "./tool-adapters";
import { WorkflowError } from "./workflow";

const unavailable = () => new WorkflowError("This tool or record is unavailable or you do not have access.", 404);
const stale = () => new WorkflowError("The record changed. Refresh and check the latest details before trying again.", 409);
const target = { id: z.uuid(), expectedRevision: z.number().int().positive() };
const name = z.string().trim().min(2).max(120);
const location = z.string().trim().min(1).max(100);
const note = z.string().trim().min(2).max(300);
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const quantity = z.number().int().min(0).max(1_000_000_000);

const bookingChange = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("add-resource"), name, location }),
  z.strictObject({ operation: z.enum(["pause", "resume"]), ...target }),
  z.strictObject({ operation: z.literal("book"), ...target, title: name, day: z.iso.date(), start: time, end: time }),
  z.strictObject({ operation: z.literal("cancel"), id: z.uuid(), note }),
]);
const stockChange = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("add-item"), name, location, code: z.string().trim().min(1).max(40),
    unit: z.string().trim().min(1).max(30), quantity, reorderLevel: quantity }),
  z.strictObject({ operation: z.enum(["receive", "use"]), ...target, quantity: quantity.positive(), note }),
  z.strictObject({ operation: z.literal("count"), ...target, quantity, note }),
  z.strictObject({ operation: z.literal("settings"), ...target, location, reorderLevel: quantity }),
]);
const articleFields = z.strictObject({ title: name, topic: z.string().trim().min(1).max(60),
  body: z.string().trim().min(2).max(12000) });
const articleChange = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("new-article"), ...articleFields.shape }),
  z.strictObject({ operation: z.literal("save-worksheet"), requestId: z.uuid(), documentId: z.uuid(),
    version: z.number().int().positive(), toolId: z.enum(["document-review", "document-registry"]),
    skillId: z.string().min(1).max(80), skillVersion: z.number().int().positive(),
    title: name, topic: articleFields.shape.topic, sections: z.array(z.string().max(12000)).length(3) }),
  z.strictObject({ operation: z.literal("edit-article"), ...target, ...articleFields.shape }),
  z.strictObject({ operation: z.enum(["publish", "archive", "restore"]), ...target }),
]);

export const workplaceChange = z.union([
  bookingChange.transform((input) => ({ tool: "resource-bookings" as const, input })),
  stockChange.transform((input) => ({ tool: "stock-control" as const, input })),
  articleChange.transform((input) => ({ tool: "knowledge-base" as const, input })),
]);
export type WorkplaceOperation = z.infer<typeof workplaceChange>["input"]["operation"];

function access(actor: Actor, domainId: string, tool: WorkplaceToolId, manage = false) {
  if (!z.uuid().safeParse(domainId).success || !workplaceToolIds.includes(tool)) throw unavailable();
  const current = accountById(actor.id);
  if (!current) throw unavailable();
  return teamToolScope(current, domainId, tool, manage);
}

type Domain = ReturnType<typeof access>;
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Australia/Sydney" });
const localTime = (date: Date) => workDate(date) + "T" + clock.format(date);

// On a clock change, a wall time may be skipped or occur twice. Accept only unambiguous endpoints.
function checkTime(stamp: string) {
  const nominal = Date.parse(stamp + "Z");
  const offsets = new Set([-86400000, 86400000].map((shift) => {
    const sample = nominal + shift;
    return Date.parse(localTime(new Date(sample)) + "Z") - sample;
  }));
  if ([...offsets].filter((offset) => localTime(new Date(nominal - offset)) === stamp).length !== 1)
    throw new WorkflowError("Choose a time outside the Sydney daylight saving transition.");
}

type Resource = { id: string; name: string; location: string; paused: number; revision: number };
type Booking = { id: string; resourceId: string; title: string; organiser: string; day: string; start: string; end: string;
  organiserId: string; cancelledAt: string | null; cancelledBy: string | null; reason: string | null };

function schedule(domain: Domain, userId: string) {
  const now = new Date();
  const resources = db().prepare(`SELECT id, name, location, paused, revision FROM team_booking_resources
    WHERE domain_id = ? ORDER BY paused, name`).all(domain.id) as Resource[];
  const rows = db().prepare(`SELECT b.id, b.resource_id AS resourceId, b.title, b.day, b.start_time AS start, b.end_time AS end,
    b.organiser_id AS organiserId, u.name AS organiser, b.cancelled_at AS cancelledAt, c.name AS cancelledBy, b.reason
    FROM team_bookings b JOIN team_booking_resources r ON r.id = b.resource_id JOIN users u ON u.id = b.organiser_id
    LEFT JOIN users c ON c.id = b.cancelled_by WHERE r.domain_id = ? ORDER BY b.day, b.start_time`).all(domain.id) as Booking[];
  const current = localTime(now);
  return { today: workDate(now), resources, bookings: rows.map(({ organiserId, ...row }) => {
    const mine = organiserId === userId;
    const active = !row.cancelledAt && row.day + "T" + row.end > current;
    return { ...row, mine, active, canCancel: active && (mine || domain.canManage) };
  }) };
}

function changeBooking(domain: Domain, userId: string, input: z.infer<typeof bookingChange>) {
  const now = new Date();
  if (input.operation === "add-resource") {
    const id = randomUUID();
    const result = db().prepare(`INSERT INTO team_booking_resources (id, domain_id, name, location)
      VALUES (?, ?, ?, ?) ON CONFLICT(domain_id, name) DO NOTHING`).run(id, domain.id, input.name, input.location);
    if (!result.changes) throw new WorkflowError("That resource name is already in use in this department.", 409);
    return { id };
  }
  if (input.operation === "cancel") {
    const row = db().prepare(`SELECT b.organiser_id AS organiserId, b.day, b.end_time AS end, b.cancelled_at AS cancelledAt
      FROM team_bookings b JOIN team_booking_resources r ON b.resource_id = r.id WHERE b.id = ? AND r.domain_id = ?`)
      .get(input.id, domain.id) as Pick<Booking, "organiserId" | "day" | "end" | "cancelledAt"> | undefined;
    if (!row || (!domain.canManage && row.organiserId !== userId)) throw unavailable();
    if (row.cancelledAt || row.day + "T" + row.end <= localTime(now)) throw new WorkflowError("This booking has ended or was cancelled.", 409);
    db().prepare("UPDATE team_bookings SET cancelled_at = ?, cancelled_by = ?, reason = ? WHERE id = ?")
      .run(now.toISOString(), userId, input.note, input.id);
    return { id: input.id };
  }
  const resource = db().prepare("SELECT paused, revision FROM team_booking_resources WHERE domain_id = ? AND id = ?")
    .get(domain.id, input.id) as Pick<Resource, "paused" | "revision"> | undefined;
  if (!resource) throw unavailable();
  if (resource.revision !== input.expectedRevision || !!resource.paused !== (input.operation === "resume")) throw stale();
  if (input.operation === "book") {
    if (input.start >= input.end) throw new WorkflowError("Choose an end time after the start time on the same day.");
    if (input.day + "T" + input.start < localTime(now)) throw new WorkflowError("Choose a start time that has not passed in Sydney.");
    checkTime(input.day + "T" + input.start);
    checkTime(input.day + "T" + input.end);
    // The immediate transaction serializes the overlap check and insert. Adjacent slots are allowed.
    const overlap = db().prepare(`SELECT 1 FROM team_bookings WHERE resource_id = ? AND day = ? AND cancelled_at IS NULL
      AND start_time < ? AND end_time > ?`).get(input.id, input.day, input.end, input.start);
    if (overlap) throw new WorkflowError("This time overlaps another booking. Choose a different time.", 409);
    const id = randomUUID();
    db().prepare(`INSERT INTO team_bookings (id, resource_id, organiser_id, title, day, start_time, end_time, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, input.id, userId, input.title, input.day, input.start, input.end, now.toISOString());
    return { id };
  }
  const pause = input.operation === "pause";
  if (pause && db().prepare(`SELECT 1 FROM team_bookings WHERE resource_id = ? AND cancelled_at IS NULL
    AND (day || 'T' || end_time) > ?`).get(input.id, localTime(now)))
    throw new WorkflowError("Cancel or finish the remaining bookings before pausing this resource.");
  db().prepare("UPDATE team_booking_resources SET paused = ?, revision = revision + 1 WHERE id = ?")
    .run(Number(pause), input.id);
  return { id: input.id };
}

type StockItem = { id: string; name: string; code: string; unit: string; location: string;
  quantity: number; reorderLevel: number; revision: number };
type Movement = { actor: string; kind: string; change: number; balance: number; note: string; at: string };

function inventory(domainId: string) {
  const items = db().prepare(`SELECT id, name, code, unit, location, quantity, reorder_level AS reorderLevel, revision
    FROM team_stock_items WHERE domain_id = ? ORDER BY quantity <= reorder_level DESC, quantity, code`).all(domainId) as StockItem[];
  const movements = db().prepare(`SELECT m.item_id AS itemId, u.name AS actor, m.kind, m.change, m.balance, m.note, m.created_at AS at
    FROM team_stock_movements m JOIN team_stock_items i ON i.id = m.item_id JOIN users u ON u.id = m.actor_id
    WHERE i.domain_id = ? ORDER BY m.id DESC`).all(domainId) as (Movement & { itemId: string })[];
  const history = new Map<string, Movement[]>();
  for (const { itemId, ...movement } of movements) {
    const events = history.get(itemId) ?? [];
    events.push(movement);
    history.set(itemId, events);
  }
  return items.map((row) => ({ ...row, movements: history.get(row.id) ?? [] }));
}

function changeStock(domainId: string, userId: string, input: z.infer<typeof stockChange>) {
  const log = (id: string, kind: string, change: number, balance: number, note: string) => {
    db().prepare(`INSERT INTO team_stock_movements (item_id, actor_id, kind, change, balance, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, userId, kind, change, balance, note, new Date().toISOString());
    return { id };
  };
  if (input.operation === "add-item") {
    const id = randomUUID();
    const result = db().prepare(`INSERT INTO team_stock_items (id, domain_id, code, name, unit, location, quantity, reorder_level)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(domain_id, code) DO NOTHING`)
      .run(id, domainId, input.code, input.name, input.unit, input.location, input.quantity, input.reorderLevel);
    if (!result.changes) throw new WorkflowError("This item code is already in use in this department.", 409);
    return log(id, "Opening balance", input.quantity, input.quantity, `${input.location} · Reorder at ${input.reorderLevel}`);
  }
  const row = db().prepare("SELECT revision, quantity FROM team_stock_items WHERE domain_id = ? AND id = ?")
    .get(domainId, input.id) as Pick<StockItem, "revision" | "quantity"> | undefined;
  if (!row) throw unavailable();
  if (row.revision !== input.expectedRevision) throw stale();
  if (input.operation === "settings") {
    db().prepare("UPDATE team_stock_items SET location = ?, reorder_level = ?, revision = revision + 1 WHERE id = ?")
      .run(input.location, input.reorderLevel, input.id);
    return log(input.id, "Settings updated", 0, row.quantity, `${input.location} · Reorder at ${input.reorderLevel}`);
  }
  const delta = input.operation === "count" ? input.quantity - row.quantity :
    input.operation === "use" ? -input.quantity : input.quantity;
  const balance = row.quantity + delta;
  if (balance < 0) throw new WorkflowError(`Only ${row.quantity} left. Enter a smaller quantity.`);
  if (!quantity.safeParse(balance).success) throw new WorkflowError("The resulting balance exceeds the stock limit of 1,000,000,000.");
  db().prepare("UPDATE team_stock_items SET quantity = ?, revision = revision + 1 WHERE id = ?").run(balance, input.id);
  return log(input.id, { use: "Used", receive: "Received", count: "Stocktake" }[input.operation], delta, balance, input.note);
}

type ArticleText = z.infer<typeof articleFields>;
type Version = ArticleText & { version: number; publisher: string; at: string };
type Article = { id: string; live: Version | null; draft: ArticleText | null; history: Version[];
  source?: { href: string; filename: string; version: number; current: boolean; skill: string };
  revision: number; archived: boolean; editor: string; updatedAt: string };
type ArticleRow = { id: string; revision: number; draft: string | null; publishedVersion: number | null;
  archivedAt: string | null; editor: string; updatedAt: string };

function articles(domain: Domain) {
  // Select only the live version for readers, including when an admin has started another draft.
  const versions = db().prepare(`SELECT v.article_id AS articleId, v.version, v.title, v.topic, v.body,
    u.name AS publisher, v.published_at AS at FROM team_article_versions v JOIN team_articles a ON a.id = v.article_id
    JOIN users u ON u.id = v.published_by WHERE a.domain_id = ?
      AND (? = 1 OR (a.archived_at IS NULL AND v.version = a.published_version)) ORDER BY v.published_at DESC, v.version DESC`)
    .all(domain.id, Number(domain.canManage)) as (Version & { articleId: string })[];
  if (!domain.canManage) return versions.map(({ articleId, ...live }) => ({ id: articleId, live }));
  const history = new Map<string, Version[]>();
  for (const { articleId, ...version } of versions) {
    const list = history.get(articleId) ?? [];
    list.push(version);
    history.set(articleId, list);
  }
  const sources = db().prepare(`SELECT s.article_id AS articleId, s.document_id AS documentId, s.version, v.filename,
    s.skill_id AS skillId, s.skill_version AS skillVersion, d.current_version AS currentVersion, d.archived_at AS archivedAt,
    mt.tool_id AS toolId FROM team_article_sources s JOIN review_documents d ON s.document_id = d.id
    JOIN review_document_versions v ON v.document_id = d.id AND v.version = s.version
    JOIN module_tools mt ON mt.domain_id = d.domain_id AND mt.tool_id IN ('document-review', 'document-registry')
    WHERE d.domain_id = ? ORDER BY mt.tool_id = 'document-review'`).all(domain.id) as
    { articleId: string; documentId: string; version: number; filename: string; skillId: string; skillVersion: number;
      currentVersion: number; archivedAt: string | null; toolId: "document-review" | "document-registry" }[];
  const links = new Map(sources.map((s) => [s.articleId, {
    href: teamToolHref(domain.id, s.toolId) + "&document=" + s.documentId + "#document-details", filename: s.filename, version: s.version,
    current: !s.archivedAt && s.currentVersion === s.version,
    skill: `${workspaceSkill(s.skillId)?.name ?? s.skillId} v${s.skillVersion}`,
  }]));
  const rows = db().prepare(`SELECT a.id, a.revision, a.draft, a.published_version AS publishedVersion,
    a.archived_at AS archivedAt, u.name AS editor, a.updated_at AS updatedAt
    FROM team_articles a JOIN users u ON u.id = a.updated_by WHERE a.domain_id = ? ORDER BY a.updated_at DESC`)
    .all(domain.id) as ArticleRow[];
  return rows.map(({ draft, publishedVersion, archivedAt, ...row }): Article => {
    const list = history.get(row.id) ?? [];
    return { ...row, source: links.get(row.id), archived: !!archivedAt, draft: draft ? articleFields.parse(JSON.parse(draft)) : null,
      live: list.find((item) => item.version === publishedVersion) ?? null,
      history: list.filter((item) => item.version !== publishedVersion) };
  });
}

function changeArticle(domainId: string, userId: string, input: z.infer<typeof articleChange>): { id: string } {
  const at = new Date().toISOString();
  if (input.operation === "save-worksheet") {
    // The caller has rechecked Knowledge base administration inside this transaction.
    const actor = accountById(userId);
    if (!actor) throw unavailable();
    teamToolScope(actor, domainId, input.toolId, true);
    const skill = workspaceSkill(input.skillId);
    if (!skill || skill.sources.length !== 1 || skill.version !== input.skillVersion)
      throw new WorkflowError("Choose a current single-source worksheet.");
    const body = worksheetText(skill, input.sections);
    if (!body || body.length > 12000) throw new WorkflowError("Keep some draft text and limit the article to 12,000 characters including headings.");
    const hash = createHash("sha256").update(JSON.stringify([domainId, input])).digest("hex");
    const saved = db().prepare(`SELECT article_id AS id, input_hash AS hash FROM team_article_sources
      WHERE created_by = ? AND request_id = ?`).get(userId, input.requestId);
    if (saved) {
      if (saved.hash !== hash) throw new WorkflowError("This worksheet was already saved. Open the article to edit it.", 409);
      return { id: String(saved.id) };
    }
    const source = db().prepare(`SELECT 1 FROM review_documents d JOIN review_document_versions v
      ON v.document_id = d.id AND v.version = d.current_version WHERE d.domain_id = ? AND d.id = ?
      AND d.current_version = ? AND d.archived_at IS NULL AND v.status = 'approved'`).get(domainId, input.documentId, input.version);
    if (!source) throw new WorkflowError("Open the current approved document before saving a draft.", 409);
    const article = changeArticle(domainId, userId, { operation: "new-article", title: input.title, topic: input.topic, body });
    db().prepare(`INSERT INTO team_article_sources
      (article_id, document_id, version, skill_id, skill_version, created_by, request_id, input_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(article.id, input.documentId, input.version, skill.id, skill.version,
      userId, input.requestId, hash);
    return article;
  }
  if (input.operation === "new-article") {
    const id = randomUUID();
    db().prepare("INSERT INTO team_articles (id, domain_id, draft, updated_by, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, domainId, JSON.stringify({ title: input.title, topic: input.topic, body: input.body }), userId, at);
    return { id };
  }
  const row = db().prepare(`SELECT revision, draft, published_version AS publishedVersion, archived_at AS archivedAt
    FROM team_articles WHERE domain_id = ? AND id = ?`).get(domainId, input.id) as
    Pick<ArticleRow, "revision" | "draft" | "publishedVersion" | "archivedAt"> | undefined;
  if (!row) throw unavailable();
  if (row.revision !== input.expectedRevision || !!row.archivedAt !== (input.operation === "restore")) throw stale();
  let { draft, publishedVersion, archivedAt } = row;
  if (input.operation === "edit-article") {
    draft = JSON.stringify({ title: input.title, topic: input.topic, body: input.body });
  } else if (input.operation === "publish") {
    if (!draft) throw new WorkflowError("Save a draft before publishing.");
    const content = articleFields.parse(JSON.parse(draft));
    const { next } = db().prepare("SELECT COALESCE(MAX(version), 0) + 1 AS next FROM team_article_versions WHERE article_id = ?")
      .get(input.id) as { next: number };
    db().prepare(`INSERT INTO team_article_versions (article_id, version, title, topic, body, published_by, published_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(input.id, next, content.title, content.topic, content.body, userId, at);
    publishedVersion = next;
    draft = null;
  } else if (input.operation === "archive") {
    archivedAt = at;
  } else {
    if (!draft) {
      const latest = db().prepare("SELECT title, topic, body FROM team_article_versions WHERE article_id = ? AND version = ?")
        .get(input.id, publishedVersion);
      if (!latest) throw stale();
      draft = JSON.stringify(latest);
    }
    publishedVersion = null;
    archivedAt = null;
  }
  db().prepare(`UPDATE team_articles SET draft = ?, published_version = ?, archived_at = ?, updated_by = ?,
    updated_at = ?, revision = revision + 1 WHERE id = ?`).run(draft, publishedVersion, archivedAt, userId, at, input.id);
  return { id: input.id };
}

export function workplaceWorkspace(actor: Actor, domainId: string, tool: WorkplaceToolId) {
  const domain = access(actor, domainId, tool);
  if (tool === "resource-bookings") return { workplace: tool, domain, ...schedule(domain, actor.id) } as const;
  if (tool === "stock-control") return { workplace: tool, domain, items: inventory(domainId),
    handoffs: stockHandoffs(actor, domainId), period: workDate().slice(0, 7) } as const;
  return { workplace: tool, domain, articles: articles(domain) } as const;
}

export function saveWorkplaceChange(actor: Actor, domainId: string, raw: unknown) {
  const parsed = workplaceChange.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the required fields, dates, quantities and text lengths.");
  const { tool, input } = parsed.data;
  return transaction(() => {
    const memberAction = input.operation === "book" || input.operation === "cancel" || input.operation === "use";
    const domain = access(actor, domainId, tool, !memberAction);
    if (tool === "resource-bookings") return changeBooking(domain, actor.id, input);
    if (tool === "stock-control") return changeStock(domain.id, actor.id, input);
    return changeArticle(domain.id, actor.id, input);
  });
}
