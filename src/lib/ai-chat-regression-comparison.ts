import type { ChatBenchmarkCaseResult, ChatBenchmarkExecution } from "./ai-chat-benchmark";

export type RegressionResultFilter = "all" | "attention" | "new-failures";

export const guidedChangeLabels = {
  regressed: "New guided failure",
  recovered: "Recovered",
  still_failing: "Still failing",
  unavailable: "Comparison unavailable",
} as const;

export function benchmarkCaseKey({ name, group }: ChatBenchmarkCaseResult) {
  return group?.caseId ?? `${group?.version ?? ""}:${name}`;
}

export function benchmarkModelsMatch(first?: ChatBenchmarkExecution, second?: ChatBenchmarkExecution) {
  return !first || !second || (first.model === second.model &&
    (!first.responseModel || !second.responseModel || first.responseModel === second.responseModel));
}

export function compareRegressionCases(current: ChatBenchmarkCaseResult[], baseline?: ChatBenchmarkCaseResult[]) {
  const earlierCases = new Map(baseline?.map((result) => [benchmarkCaseKey(result), result]));
  return current.map((result) => {
    const earlier = earlierCases.get(benchmarkCaseKey(result));
    let change: keyof typeof guidedChangeLabels | null = null;
    if (baseline) {
      if (!earlier || earlier.guided === "unavailable" || result.guided === "unavailable" ||
        !benchmarkModelsMatch(earlier.guidedExecution, result.guidedExecution)) change = "unavailable";
      else if (earlier.guided === "passed" && result.guided !== "passed") change = "regressed";
      else if (earlier.guided !== "passed") change = result.guided === "passed" ? "recovered" : "still_failing";
    }
    const needsAttention = result.standard !== "passed" || result.guided !== "passed" ||
      !benchmarkModelsMatch(result.standardExecution, result.guidedExecution);
    return { result, earlier, change, needsAttention };
  });
}
