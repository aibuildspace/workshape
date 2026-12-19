import { z } from "zod";

export const dashboardBlocks = {
  summary: "Expense summary",
  trend: "Monthly expenses",
  drivers: "Largest variances",
};
const block = z.enum(["summary","trend","drivers"]);
export const layoutFields = z.strictObject({
  title: z.string(),
  blocks: z.array(block),
  months: z.enum(["3","6"]),
  chart: z.enum(["bars","table"]),
  grouping: z.enum(["organisation","category"]),
});
export const dashboardLayout = layoutFields.extend({
  title: z.string().trim().min(1).max(80).regex(/^[^<>\u0000-\u001f]+$/),
  blocks: z.array(block).min(1).max(3).refine(blocks=>new Set(blocks).size===blocks.length),
});
export type DashboardLayout = z.infer<typeof dashboardLayout>;
export const defaultLayout: DashboardLayout = {
  title:"Executive dashboard", blocks:["summary","trend"], months:"6", chart:"bars", grouping:"organisation",
};
export const layoutUpdate = z.strictObject({
  revision:z.number().int().nonnegative(), layout:dashboardLayout,
});
export const layoutRequest = layoutUpdate.extend({instruction:z.string().trim().min(1).max(600)});
