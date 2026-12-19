import { contractObligationsSkill } from "./agent-skills";
import type { WorkspaceSkillId } from "./workspace-skills";

// Add future agent examples here with a matching validated parser, proposal schema, and review flow.
export const agentTemplates = [{
  id: "contract-obligations",
  title: "Contract obligations",
  description: "Read source documents and propose obligations for human approval.",
  inputObjectId: "contracts",
  inputObjectName: "Contracts",
  outputObjectId: "obligations",
  outputObjectName: "Obligations",
  skillId: contractObligationsSkill.id,
  reviewSkillIds: ["summarise", "contract-dates", "missing-information", "extract-actions"] as const satisfies readonly WorkspaceSkillId[],
  sourceTools: ["document", "spreadsheet"],
  defaultInstructions: "",
}] as const;

export function agentTemplate(id: string) {
  return agentTemplates.find((template) => template.id === id);
}
