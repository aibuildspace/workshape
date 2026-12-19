"use server";

import { revalidatePath } from "next/cache";
import { answerQuestion, drillQuestion, questionCatalog, questionInput, questionDrillInput } from "@/lib/ask-question";
import { refreshAnalysis } from "@/lib/assistant-analysis";
import { setAssistantEnabled } from "@/lib/assistant-settings";
import { currentWebSession, requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export async function assistantSetting(input:FormData) {
  const session=await currentWebSession();
  const state=input.get("enabled");
  if (!session || session.impersonating || session.signedIn.role!=="function_owner" || (state!=="on" && state!=="off"))
    throw new WorkflowError("Workspace settings are unavailable.",403);
  setAssistantEnabled(session.signedIn,state==="on");
  revalidatePath("/","layout");
}

function problem(error:unknown) {
  return {denied:error instanceof WorkflowError && [403,404].includes(error.status),
    error:error instanceof WorkflowError ? error.message : "Could not answer this time. Try again or choose a quick question."};
}

export async function loadSources() {
  const actor=await requireActor();
  try { return questionCatalog(actor); } catch (error) { return problem(error); }
}

export async function ask(raw:unknown) {
  const actor=await requireActor();
  const input=questionInput.safeParse(raw);
  if (!input.success) return {denied:false,error:"Check the source and enter a question of up to 800 characters."};
  try { return await answerQuestion(actor,input.data,AbortSignal.timeout(30000)); }
  catch (error) { return problem(error); }
}

export async function refreshAnswer(raw:unknown) {
  const actor=await requireActor();
  const input=questionInput.safeParse(raw);
  if (!input.success) return {denied:false,error:"Choose a report to refresh."};
  try { return await refreshAnalysis(actor,input.data,AbortSignal.timeout(60000)); }
  catch (error) { return problem(error); }
}

export async function questionDrill(raw:unknown) {
  const actor=await requireActor();
  const input=questionDrillInput.safeParse(raw);
  if (!input.success) return {error:"Check the group and try again."};
  try { return {result:drillQuestion(actor,input.data)}; }
  catch (error) { return problem(error); }
}
