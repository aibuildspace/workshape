import { z } from "zod";
import { recruitmentToolManifest } from "./tool-manifests";
import type { RecruitmentDesign } from "./recruitment-design-schema";
export { recruitmentDesignSchema, roleSections, validRecruitmentDesign, type RecruitmentDesign } from "./recruitment-design-schema";

export const recruitmentStages = recruitmentToolManifest.workflow.stages;
export function recruitmentStageRequiresReview(current: keyof typeof recruitmentStages, next: keyof typeof recruitmentStages) {
  return next !== current && (recruitmentToolManifest.workflow.review_required_for as readonly string[]).includes(next);
}
export const recruitmentAccents = { forest: "Forest", navy: "Navy", plum: "Plum" } as const;
export function defaultRecruitmentDesign(name: string): RecruitmentDesign {
  return { brandName: name, ...structuredClone(recruitmentToolManifest.defaults.page_design) };
}
export const recruitmentRoleSchema = z.object({
  title: z.string().trim().min(2).max(120), location: z.string().trim().min(2).max(100),
  arrangement: z.enum(["On-site", "Hybrid", "Remote"]), employment: z.enum(["Full-time", "Part-time", "Contract", "Casual"]),
  about: z.string().trim().min(20).max(5000), responsibilities: z.string().trim().min(10).max(5000),
  requirements: z.string().trim().min(10).max(5000),
}).strict();
export type RecruitmentRole = z.infer<typeof recruitmentRoleSchema>;
export const candidateDetailsSchema = z.object({
  name: z.string().trim().min(2).max(100), email: z.email().max(254).transform((value) => value.toLowerCase()),
  headline: z.string().trim().max(160), location: z.string().trim().max(100),
  summary: z.string().trim().min(10).max(3000), experience: z.string().trim().max(8000),
}).strict();
export type CandidateDetails = z.infer<typeof candidateDetailsSchema>;
