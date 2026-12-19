import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { generateTracedText } from "./ai-model-trace";
import { aiModelRoute, runRoutedAi } from "./ai-model-routing";
import { aiModel } from "./ai-provider";
import { checkDashboardEdit } from "./finance-reports";
import { layoutRequest, layoutFields, dashboardLayout } from "./finance-dashboard-fields";
import { libraryToolManifest } from "./tool-manifests";
import { WorkflowError } from "./workflow";

const skill = libraryToolManifest("finance-reports").skills.layout;
const proposal = z.strictObject({
  status:z.enum(["proposed","clarify"]), message:z.string(), layout:layoutFields,
});

export async function suggestDashboard(actor:Actor,id:string,raw:unknown,signal:AbortSignal) {
  const request = layoutRequest.safeParse(raw);
  if (!request.success) throw new WorkflowError("Check your layout and enter an instruction of up to 600 characters.",400);
  const {revision,layout,instruction} = request.data;
  checkDashboardEdit(actor,id,revision);
  const route = aiModelRoute("default");
  const {result} = await runTracedAi(actor,"chat",id,async ()=>{
    const {output} = await runRoutedAi(route,signal,async model=>{
      const reply = await generateTracedText({
        model:aiModel(model),system:skill.instructions.join(" "),
        prompt:JSON.stringify({instruction,layout}),
        output:Output.object({schema:proposal}),maxOutputTokens:1600,maxRetries:0,abortSignal:signal,
      });
      return reply.output;
    });
    checkDashboardEdit(actor,id,revision);
    if (output.status==="clarify") {
      return {question:output.message.trim().slice(0,400) || "Which dashboard section would you like to change?"};
    }
    const draft = dashboardLayout.safeParse(output.layout);
    if (!draft.success) throw new WorkflowError("AI returned an unsupported layout. Your draft is unchanged.",502);
    return {layout:draft.data};
  },{
    evaluation:{promptVersion:skill.prompt_version,check:()=>({reply:"passed",appLinks:"skipped",workspaceActions:"skipped"})},
    modelRoute:()=>({model:route.model,guidance:null}),
  });
  return result;
}
