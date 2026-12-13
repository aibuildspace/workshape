import { candidateDetailsSchema, type CandidateDetails } from "./recruitment-fields";
import { delimitedFinanceRows } from "./finance-file";
import { WorkflowError } from "./workflow";
import { recruitmentToolManifest } from "./tool-manifests";

export const recruitmentCsvLimit = recruitmentToolManifest.imports.csv.max_bytes;
export const recruitmentCsvHeaders = recruitmentToolManifest.imports.csv.headers;
export function parseRecruitmentCsv(text: unknown): CandidateDetails[] {
  if (typeof text !== "string" || !text.trim() || Buffer.byteLength(text) > recruitmentCsvLimit)
    throw new WorkflowError("Choose a nonempty candidate CSV up to 500 KB.");
  const rows = delimitedFinanceRows(text, recruitmentCsvHeaders);
  if (rows.length > recruitmentToolManifest.imports.csv.max_rows) throw new WorkflowError(`Import up to ${recruitmentToolManifest.imports.csv.max_rows} candidates at a time.`);
  const seen = new Set<string>();
  return rows.map((row, index) => {
    const parsed = candidateDetailsSchema.safeParse(Object.fromEntries(recruitmentCsvHeaders.map((key, column) => [key, row[column]])));
    if (!parsed.success) throw new WorkflowError(`CSV row ${index + 2}: check the name, email, background, and field lengths. No candidates were imported.`);
    if (seen.has(parsed.data.email)) throw new WorkflowError(`CSV row ${index + 2} repeats an email address in this file. No candidates were imported.`);
    seen.add(parsed.data.email);
    return parsed.data;
  });
}
