import { Readable } from "node:stream";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";
import ExcelJS from "exceljs";
import type { SourceSheet, SourceStructure } from "./document-tools";
import { WorkflowError } from "./workflow";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_TEXT = 60_000;

const types: Record<string, string> = {
  ".pdf": "application/pdf", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv", ".txt": "text/plain",
};

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("richText" in value && Array.isArray(value.richText))
      return value.richText.map((part) => part.text).join("");
    return "";
  }
  return String(value);
}

function sheetRows(sheet: ExcelJS.Worksheet): SourceSheet {
  const rows: SourceSheet["rows"] = [];
  sheet.eachRow((row) => {
    if (!Array.isArray(row.values)) return;
    const cells = Array.from(row.values.slice(1), (value) => cellText(value).replaceAll("\0", ""));
    rows.push({ number: row.number, cells });
  });
  return { name: sheet.name, rows };
}

async function readFile(filename: string, bytes: Buffer, structureCsv: boolean) {
  const safeName = filename.replace(/[\\/\r\n\0]/g, "_").trim().slice(0, 180);
  const extension = safeName.slice(safeName.lastIndexOf(".")).toLowerCase();
  const mediaType = types[extension];
  if (!mediaType) throw new WorkflowError("Upload a PDF, Word document, Excel workbook, CSV, or text file.");
  if (!bytes.length || bytes.length > MAX_UPLOAD_BYTES) throw new WorkflowError("Choose a nonempty file under 5 MB.");
  if (extension === ".pdf" && bytes.subarray(0, 5).toString() !== "%PDF-")
    throw new WorkflowError("This is not a valid PDF file.");
  if ((extension === ".docx" || extension === ".xlsx") && bytes.subarray(0, 2).toString() !== "PK")
    throw new WorkflowError("This is not a valid Office file.");

  let text = "";
  let sheets: SourceSheet[] | undefined;
  try {
    if (extension === ".pdf") {
      const parser = new PDFParse({ data: bytes });
      try { text = (await parser.getText()).text; } finally { await parser.destroy(); }
    } else if (extension === ".docx") {
      text = (await mammoth.extractRawText({ buffer: bytes })).value;
    } else if (extension === ".xlsx") {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
      sheets = workbook.worksheets.map(sheetRows);
      text = sheets.flatMap((sheet) => [`Sheet: ${sheet.name}`, ...sheet.rows.map((row) => row.cells.join(" | "))]).join("\n");
    } else {
      text = bytes.toString("utf8");
      if (extension === ".csv" && structureCsv && text.trim() && text.length <= MAX_TEXT) {
        const workbook = new ExcelJS.Workbook();
        const sheet = await workbook.csv.read(Readable.from([bytes]), { sheetName: "CSV", map: (value) => value });
        sheets = [sheetRows(sheet)];
      }
    }
  } catch {
    throw new WorkflowError("Could not read this file. Check that it opens normally and is not password protected.");
  }
  text = text.replace(/\0/g, "").trim();
  if (!text) throw new WorkflowError("No readable text was found. Scanned documents need OCR before upload.");
  if (text.length > MAX_TEXT) throw new WorkflowError("The extracted text is too long. Use a document under 60,000 characters.");
  return { filename: safeName, mediaType, text, sheets };
}

export async function extractDocument(filename: string, bytes: Buffer) {
  const file = await readFile(filename, bytes, false);
  return { filename: file.filename, mediaType: file.mediaType, text: file.text };
}

export async function convertSourceFile(filename: string, bytes: Buffer) {
  const file = await readFile(filename, bytes, true);
  if (file.sheets && !file.sheets.some((sheet) => sheet.rows.some((row) => row.cells.some((cell) => cell.trim()))))
    throw new WorkflowError("No readable cells were found. Include at least one cell with content.");
  const structure: SourceStructure = file.sheets ? { kind: "spreadsheet", version: 1, sheets: file.sheets } :
    { kind: "document", version: 1, sections: file.text.split(/\n\s*\n/).map((text) => text.trim())
      .filter(Boolean).map((text, index) => ({ number: index + 1, text })) };
  if (JSON.stringify(structure).length > 240_000)
    throw new WorkflowError("This file contains too many sections or cells. Split it into smaller files.");
  return { filename: file.filename, mediaType: file.mediaType, text: file.text, structure };
}
