import { z } from "zod";
import type { Actor } from "./accounts";
import { db } from "./db";
import { WorkflowError } from "./workflow";

const modelId = z.string().trim().regex(/^[a-zA-Z0-9._:/-]{1,120}$/);
export const optionalModelId = z.union([z.literal(""), modelId]);

export function configuredModel(value: string | undefined) {
  return modelId.safeParse(value).data;
}

const routingInput = z.object({
  defaultModel: optionalModelId, fastModel: optionalModelId, reasoningModel: optionalModelId, revision: z.number().int().nonnegative(),
}).strict();

export function savedModelRouting() {
  return db().prepare(`SELECT default_model AS defaultModel, fast_model AS fastModel, reasoning_model AS reasoningModel,
    revision FROM ai_model_routing WHERE id = 1`).get() as {
      defaultModel: string | null; fastModel: string | null; reasoningModel: string | null; revision: number;
    } | undefined;
}

export function saveModelRouting(actor: Actor, input: unknown) {
  if (actor.role !== "function_owner") throw new WorkflowError("AI settings are unavailable.", 404);
  const parsed = routingInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Enter model IDs or leave a tier blank to inherit its server setting.", 400);
  const { defaultModel, fastModel, reasoningModel, revision } = parsed.data;
  const result = db().prepare(`INSERT INTO ai_model_routing
    (id, default_model, fast_model, reasoning_model, revision, updated_by, updated_at)
    SELECT 1, ?, ?, ?, ?, ?, ?
    WHERE ? = COALESCE((SELECT revision FROM ai_model_routing WHERE id = 1), 0)
    ON CONFLICT(id) DO UPDATE SET default_model = excluded.default_model, fast_model = excluded.fast_model,
      reasoning_model = excluded.reasoning_model, revision = excluded.revision,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(defaultModel || null, fastModel || null, reasoningModel || null, revision + 1, actor.id, new Date().toISOString(), revision);
  if (!result.changes) throw new WorkflowError("Model routing changed. Reload its settings before saving.", 409);
  return { revision: revision + 1 };
}

export function savedJevPilot() {
  return db().prepare("SELECT model, enabled, report, revision FROM ai_jev_pilot WHERE id = 1").get() as {
    model: string | null; enabled: 0 | 1; report: string | null; revision: number;
  } | undefined;
}

export function jevModel() {
  return savedJevPilot()?.model ?? configuredModel(process.env.WORKSHAPE_JEV_MODEL);
}
