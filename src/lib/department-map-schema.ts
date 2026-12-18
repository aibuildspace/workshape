import { z } from "zod";

const stepId = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const stepSchema = z.object({
  id: stepId,
  kind: z.enum(["start", "action", "decision", "end"]),
  label: z.string().trim().min(2, "Give every box a label of at least 2 characters.").max(100),
  owner: z.string().trim().max(100),
  detail: z.string().trim().max(500),
  sourceIds: z.array(z.string().max(100)).max(5),
  position: z.object({ x: z.number().finite().min(-10000).max(10000),
    y: z.number().finite().min(-10000).max(10000) }).strict().optional(),
}).strict();
const connectionSchema = z.object({
  from: stepId, to: stepId, label: z.string().trim().max(100),
}).strict();

export const mapNotesLimit = 16000;
const mapFields = {
  name: z.string().trim().min(2, "Give the process a name of at least 2 characters.").max(100),
  purpose: z.string().trim().max(1000),
  steps: z.array(stepSchema).max(30),
  connections: z.array(connectionSchema).max(60),
  questions: z.array(z.string().trim().min(1).max(300)).max(8),
};
export const departmentMapSchema = z.object({
  ...mapFields,
  notes: z.string().max(mapNotesLimit).optional(),
}).strict().superRefine(validateGraph);

function validateGraph(map: { steps: { id: string }[]; connections: z.infer<typeof connectionSchema>[] }, ctx: z.RefinementCtx) {
  const ids = new Set<string>();
  for (const [index, step] of map.steps.entries()) {
    if (ids.has(step.id)) ctx.addIssue({ code: "custom", path: ["steps", index, "id"], message: "Step IDs must be unique." });
    ids.add(step.id);
  }
  const edges = new Set<string>();
  for (const [index, edge] of map.connections.entries()) {
    if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to)
      ctx.addIssue({ code: "custom", path: ["connections", index], message: "Connect two different existing steps." });
    const key = `${edge.from}:${edge.to}:${edge.label}`;
    if (edges.has(key)) ctx.addIssue({ code: "custom", path: ["connections", index], message: "This connection already exists." });
    edges.add(key);
  }
}

export const aiDepartmentMapSchema = z.object({
  // The model describes the process. Layout belongs to the editor.
  map: z.object({
    ...mapFields,
    steps: z.array(stepSchema.omit({ position: true }).extend({
      owner: stepSchema.shape.owner.describe("Role or team that performs this particular step, as named in the brief or files. Empty if unspecified."),
    })).max(30),
    notes: z.string().max(mapNotesLimit),
  }).strict().superRefine(validateGraph),
}).strict();
export const newAiDepartmentMapSchema = z.object({
  map: aiDepartmentMapSchema.shape.map.safeExtend({
    notes: z.string().trim().min(1).max(mapNotesLimit).describe("Markdown for notes.md. Summarize the scope, trigger and any known rules."),
  }),
}).strict();
export type DepartmentMap = z.infer<typeof departmentMapSchema>;
