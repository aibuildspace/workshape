import { accountById, type Actor } from "./accounts";
import { db } from "./db";
import { WorkflowError } from "./workflow";

export function reportBuilderEnabled() {
  return db().prepare("SELECT enabled FROM report_builder_settings ORDER BY id DESC LIMIT 1").get()?.enabled !== 0;
}

export function setReportBuilderEnabled(actor:Actor,enabled:boolean) {
  if (accountById(actor.id)?.role!=="function_owner" || typeof enabled!=="boolean")
    throw new WorkflowError("Only the function owner can change workspace tools.",403);
  db().prepare("INSERT INTO report_builder_settings(enabled,actor_id,changed_at) VALUES(?,?,?)")
    .run(Number(enabled),actor.id,new Date().toISOString());
}
