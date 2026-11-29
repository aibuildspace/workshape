import { z } from "zod";

export const documentTools = {
  document: { id: "document-to-object", name: "Document to object", formats: "PDF, Word, TXT" },
  spreadsheet: { id: "spreadsheet-to-object", name: "Spreadsheet to object", formats: "XLSX, CSV" },
} as const;

export const sourceStructureSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("document"), version: z.literal(1),
    sections: z.array(z.object({ number: z.number().int().positive(), text: z.string().min(1) })).min(1) }),
  z.object({ kind: z.literal("spreadsheet"), version: z.literal(1),
    sheets: z.array(z.object({ name: z.string(), rows: z.array(z.object({
      number: z.number().int().positive(), cells: z.array(z.string()),
    })) })).min(1) }),
]);

export type SourceStructure = z.infer<typeof sourceStructureSchema>;
export type SourceSheet = Extract<SourceStructure, { kind: "spreadsheet" }>["sheets"][number];
