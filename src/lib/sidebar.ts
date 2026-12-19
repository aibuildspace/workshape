import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { toolDirectory, type DirectoryTool } from "./tool-directory";
import { WorkflowError } from "./workflow";

export type Shortcut = { key: string; name: string; href: string; toolId?: string; department?: string };

const standard: Shortcut[] = [
  { key: "maps", name: "Processes", href: "/maps" },
  { key: "work", name: "Work", href: "/work" },
  { key: "processes", name: "Request forms", href: "/processes" },
  { key: "tools", name: "Tools", href: "/tools" },
  { key: "modules", name: "Departments", href: "/modules" },
];
const defaults = standard.map(item => item.key);

export function toolShortcut(tool: DirectoryTool): Shortcut {
  return { key: `${tool.id}:${tool.department?.id ?? "shared"}`, name: tool.name, href: tool.href,
    toolId: tool.id, department: tool.department?.name };
}

const key = z.string().min(1).max(200);
export const sidebarChange = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("pin"), key, pinned: z.boolean() }),
  z.strictObject({ operation: z.literal("save"), keys: z.array(key).max(1000), revision: z.number().int().nonnegative() }),
]);

// Store identifiers only. Resolve labels, departments and routes against current access on every read.
export function sidebarSettings(actor: Actor, editing = false) {
  const user = accountById(actor.id);
  if (!user) throw new WorkflowError("Account unavailable.", 404);
  const saved = db().prepare("SELECT shortcuts, revision FROM sidebar_preferences WHERE user_id = ?")
    .get(user.id) as { shortcuts: string; revision: number } | undefined;
  const keys: string[] = saved ? JSON.parse(saved.shortcuts) : defaults;
  const choices = [...standard];
  if (editing || keys.some(k => !defaults.includes(k))) {
    const tools = toolDirectory(user).map(toolShortcut);
    choices.push(...tools.sort((a, b) => a.name.localeCompare(b.name) || (a.department ?? "").localeCompare(b.department ?? "")));
  }
  const index = new Map(choices.map(item => [item.key, item]));
  const items = keys.flatMap(k => index.get(k) ?? []);
  return { revision: saved?.revision ?? 0, items, defaults, choices };
}

export function changeSidebar(actor: Actor, raw: unknown) {
  const parsed = sidebarChange.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the sidebar settings.");
  const input = parsed.data;
  return transaction(() => {
    const { items, choices, revision } = sidebarSettings(actor, true);
    const available = new Map(choices.map(item => [item.key, item]));
    let keys = items.map(item => item.key);
    if (input.operation === "save") {
      if (input.revision !== revision) throw new WorkflowError("Your sidebar changed. Reopen the editor to see the latest shortcuts.", 409);
      keys = input.keys;
    } else {
      if (!available.get(input.key)?.toolId) throw new WorkflowError("This tool is unavailable.", 404);
      if (keys.includes(input.key) === input.pinned) return;
      keys = input.pinned ? [...keys, input.key] : keys.filter(k => k !== input.key);
    }
    if (keys.length !== new Set(keys).size || keys.some(k => !available.has(k)))
      throw new WorkflowError("Choose each shortcut once from your available tools and pages.");
    db().prepare(`INSERT INTO sidebar_preferences (user_id, shortcuts, revision) VALUES (?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET shortcuts = excluded.shortcuts, revision = excluded.revision`)
      .run(actor.id, JSON.stringify(keys), revision + 1);
  });
}
