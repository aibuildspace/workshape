import { accountById, type Actor } from "./accounts";
import { db } from "./db";
import { WorkflowError } from "./workflow";

export function assistantEnabled() {
  return db().prepare("SELECT enabled FROM assistant_settings ORDER BY id DESC LIMIT 1").get()?.enabled !== 0;
}

export function setAssistantEnabled(actor:Actor, enabled:boolean) {
  if (accountById(actor.id)?.role!=="function_owner" || typeof enabled!=="boolean")
    throw new WorkflowError("Only the function owner can change workspace tools.",403);
  db().prepare("INSERT INTO assistant_settings(enabled,actor_id,changed_at) VALUES(?,?,?)")
    .run(Number(enabled),actor.id,new Date().toISOString());
}
