import { z } from "zod";

// Conversation notes are user/model supplied context, never identity or access policy.
export const chatContextSchema = z.object({
  task: z.string().trim().max(1000), employee: z.string().trim().max(100),
  department: z.string().trim().max(100), change: z.string().trim().max(500),
});
export type ChatContext = z.infer<typeof chatContextSchema>;
export const emptyChatContext: ChatContext = { task: "", employee: "", department: "", change: "" };
