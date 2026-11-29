export const contractObligationsSkill = {
  id: "extract-contract-obligations",
  name: "Contract obligation extraction",
  version: 1,
  instructions: [
    "Extract only obligations that the contract explicitly states.",
    "Use null when the contract does not state an owner or a due date. Do not infer either.",
    "Copy a short, exact evidence quote for each obligation. For a workbook or CSV, cite the evidence transcript.",
    "Leave ambiguous obligations out of the proposal and ask one useful review question when needed.",
    "Return up to 25 obligations for a human to review. Do not decide legal effect or claim completeness.",
  ],
} as const;

const skills = [contractObligationsSkill] as const;

export function agentSkill(id: string) {
  return skills.find((skill) => skill.id === id);
}
