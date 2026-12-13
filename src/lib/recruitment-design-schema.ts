import { z } from "zod";

export const roleSections = ["about", "responsibilities", "requirements"] as const;
export const recruitmentDesignSchema = z.object({
  brandName: z.string().trim().min(2).max(70), tagline: z.string().trim().min(4).max(110),
  intro: z.string().trim().min(4).max(350), accent: z.enum(["forest", "navy", "plum"]), layout: z.enum(["editorial", "compact"]),
  sections: z.array(z.object({ id: z.enum(roleSections), title: z.string().trim().min(2).max(60) }).strict()).length(3),
  profileSections: z.array(z.object({ id: z.enum(["overview", "experience", "activity"]), title: z.string().trim().min(2).max(60) }).strict()).length(3),
}).strict();
export type RecruitmentDesign = z.infer<typeof recruitmentDesignSchema>;
export function validRecruitmentDesign(raw: unknown) {
  const result = recruitmentDesignSchema.safeParse(raw);
  return result.success && new Set(result.data.sections.map(({ id }) => id)).size === 3 &&
    new Set(result.data.profileSections.map(({ id }) => id)).size === 3 ? result.data : null;
}
