"use server";

import { revalidatePath } from "next/cache";
import { suggestReport } from "@/lib/ai-report-builder";
import { changePublication, saveReport } from "@/lib/report-builder";
import { drillReport, previewReport } from "@/lib/report-data";
import { drillInput, publishReportInput, reportDefinition, reportPath, requestReport, saveReportInput } from "@/lib/report-fields";
import { setReportBuilderEnabled } from "@/lib/report-settings";
import { currentWebSession, requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

function problem(error:unknown) {
  return {error:error instanceof WorkflowError ? error.message : "Could not complete this request. Your draft is unchanged. Try again or edit manually."};
}
function updated() {
  revalidatePath(reportPath);
  revalidatePath("/objects");
}
export async function builderSetting(input:FormData) {
  const session=await currentWebSession();
  const state=input.get("enabled");
  if (!session || session.impersonating || session.signedIn.role!=="function_owner" || (state!=="on" && state!=="off"))
    throw new WorkflowError("Workspace settings are unavailable.",403);
  setReportBuilderEnabled(session.signedIn,state==="on");
  revalidatePath("/","layout");
}
export async function generate(raw:unknown) {
  const actor=await requireActor();
  const input=requestReport.safeParse(raw);
  if (!input.success) return {error:"Check your title and enter a request of up to 800 characters."};
  try {
    const answer=await suggestReport(actor,input.data,AbortSignal.timeout(30000));
    if (answer.question) return {question:answer.question};
    return {result:previewReport(actor,answer.definition)};
  } catch (error) { return problem(error); }
}
export async function preview(raw:unknown) {
  const actor=await requireActor();
  const input=reportDefinition.safeParse(raw);
  if (!input.success) return {error:"Check the report title, month and fields."};
  try { return {result:previewReport(actor,input.data)}; } catch (error) { return problem(error); }
}
export async function drill(raw:unknown) {
  const actor=await requireActor();
  const input=drillInput.safeParse(raw);
  if (!input.success) return {error:"Check the group and try again."};
  try { return {result:drillReport(actor,input.data)}; } catch (error) { return problem(error); }
}
export async function save(raw:unknown) {
  const actor=await requireActor();
  const input=saveReportInput.safeParse(raw);
  if (!input.success) return {error:"Check your report and try again."};
  try {
    const id=saveReport(actor,input.data);
    updated();
    return {id};
  } catch (error) { return problem(error); }
}
export async function publish(raw:unknown) {
  const actor=await requireActor();
  const input=publishReportInput.safeParse(raw);
  if (!input.success) return {error:"Check the report version."};
  try {
    changePublication(actor,input.data);
    updated();
    return {ok:true};
  } catch (error) { return problem(error); }
}
