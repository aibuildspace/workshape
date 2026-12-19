import { z } from "zod";
import { lifecycleToolDefaults } from "./tool-manifests";

export const lifecycleKinds = ["onboarding", "offboarding"] as const;
export type LifecycleKind = typeof lifecycleKinds[number];
export const lifecycleLabels = { onboarding: "Onboarding", offboarding: "Offboarding" } as const;
export const lifecycleArrangements = { standard: "Standard", remote: "Remote", onsite: "On-site" } as const;
export const checklistInput = z.object({
  kind: z.enum(lifecycleKinds),
  arrangement: z.enum(["standard", "remote", "onsite"]),
}).strict();

export const checklistItem = z.object({
  title: z.string().trim().min(2).max(120),
  offset: z.number().int().min(-365).max(365),
});
export type ChecklistItem = z.infer<typeof checklistItem>;

export const starterChecklists: Record<LifecycleKind, readonly ChecklistItem[]> = lifecycleToolDefaults.starter_checklists;

export function lifecycleDueDate(target: string, offset: number) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(target) || target.startsWith("0000-") || !Number.isInteger(offset) || Math.abs(offset) > 365)
    return null;
  const date = new Date(`${target}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(target)) return null;
  date.setUTCDate(date.getUTCDate() + offset);
  const due = date.toISOString().split("T", 1)[0];
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(due) && !due.startsWith("0000-") ? due : null;
}

export function planReference(planId: string) {
  return `Plan #${planId.slice(0, 8).toUpperCase()}`;
}

// Calendar offsets stay editable. Offer a weekday without moving the task across the target.
export function weekdayAlternative(target: string, offset: number) {
  const due = lifecycleDueDate(target, offset);
  if (!due) return null;
  const day = new Date(due).getUTCDay();
  if (day !== 0 && day !== 6) return null;
  const adjusted = offset + (offset > 0 ? (day === 6 ? 2 : 1) : (day === 6 ? -1 : -2));
  const date = lifecycleDueDate(target, adjusted);
  return { date, offset: adjusted };
}
