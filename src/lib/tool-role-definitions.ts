import { recruitmentToolManifest } from "./tool-manifests";

export const recruitmentToolRoles = recruitmentToolManifest.roles;
export type RecruitmentToolRole = keyof typeof recruitmentToolRoles;
export const toolRoleTemplates = { recruitment: recruitmentToolRoles } as const;
