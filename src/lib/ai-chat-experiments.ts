export const followUpExperiment = {
  id: "follow-up-v1",
  label: "Carry forward earlier answers (v1)",
  instruction: "Before asking another question, use the user's latest explicit answer to resolve the missing choice. Carry forward earlier requirements that still apply. If the choice is available under the current access and catalog, continue with that next step. If the choice is unavailable, explain the current limitation and ask only for a decision still needed.",
} as const;

export type ChatBenchmarkOptions = { routing?: "default" | "live"; experiment?: typeof followUpExperiment.id };

export function benchmarkVersionOptions(version: string): ChatBenchmarkOptions {
  const parts = version.split(":");
  return { routing: parts.includes("live") ? "live" : "default",
    experiment: parts.includes(followUpExperiment.id) ? followUpExperiment.id : undefined };
}
