import type { CellValue } from "exceljs";
import { openWorkbook } from "./spreadsheet-input";
import { WorkflowError } from "./workflow";
import { ledgerHeaders, planHeaders, type FinanceUploadKind } from "./finance-file-template";
export { ledgerHeaders, planHeaders, type FinanceUploadKind } from "./finance-file-template";

import { libraryToolManifest } from "./tool-manifests";

export const financeFileLimit = libraryToolManifest("finance-actuals").imports.ledger.max_bytes;
const rowLimit = libraryToolManifest("finance-actuals").imports.ledger.max_rows!;

function matchesHeader(cells: unknown[], headers: string[]) {
  return cells.length === headers.length && headers.every((name, index) => {
    const value = cells[index];
    return typeof value === "string" && value.trim().toLowerCase().replace(/^\ufeff/, "") === name;
  });
}

function checkedRows(records: string[][], headers: string[]) {
  if (records.length < 2 || records.length > rowLimit + 1)
    throw new WorkflowError("Use a header row and 1 to 5,000 data rows.");
  const [header, ...rows] = records;
  if (!matchesHeader(header, headers)) throw new WorkflowError(`Use this column order. ${headers.join(", ")}.`);
  if (rows.some((row) => row.length !== headers.length))
    throw new WorkflowError("Every data row must have the same columns as its header.");
  return rows.map((row) => row.map((cell) => cell.trim()));
}

export function delimitedFinanceRows(text: string, headers: string[], delimiter = ",") {
  if (typeof text !== "string" || !text.length || text.length > financeFileLimit || text.includes("\0"))
    throw new WorkflowError("Choose a readable, nonempty file up to 2 MB.");
  text = text.replace(/^\ufeff/, "");
  const records: string[][] = [];
  let field = "", record: string[] = [], quoted = false, closedQuote = false;

  function finishField() {
    record.push(field);
    field = "";
    closedQuote = false;
  }
  function finishRow() {
    finishField();
    if (record.some((item) => item.trim())) records.push(record);
    if (records.length > rowLimit + 1) throw new WorkflowError("Use 1 to 5,000 data rows.");
    record = [];
  }

  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { field += char; index++; }
      else if (char === '"') { quoted = false; closedQuote = true; }
      else field += char;
    } else if (char === delimiter) finishField();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      finishRow();
    } else if (char === '"') {
      if (field || closedQuote) throw new WorkflowError("A quoted field is invalid. Check the exported file.");
      quoted = true;
    } else if (closedQuote && !char.trim()) continue;
    else if (closedQuote) throw new WorkflowError("A quoted field is invalid. Check the exported file.");
    else field += char;
  }
  if (quoted) throw new WorkflowError("A quoted field is unfinished. Check the exported file.");
  finishRow();
  return checkedRows(records, headers);
}

function cellValue(value: CellValue, header: string, row: number) {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (value instanceof Date && header === "period" && Number.isFinite(value.getTime()))
    return value.toISOString().slice(0, 7);
  if (typeof value === "object" && ("formula" in value || "sharedFormula" in value))
    throw new WorkflowError(`Row ${row} contains a formula. Paste its values into a copy of the workbook and upload that copy.`);
  if (typeof value === "object" && "richText" in value) return value.richText.map(({ text }) => text).join("");
  throw new WorkflowError(`Row ${row} contains an unsupported cell. Use text or numbers and an Excel date or YYYY-MM for the period.`);
}

async function workbookRows(bytes: Buffer, headers: string[]) {
  const workbook = await openWorkbook(bytes).catch(() => {
    throw new WorkflowError("Could not read this Excel workbook. Check that it opens normally and is not password protected.");
  });
  const matches = workbook.worksheets.filter((sheet) => {
    const values = sheet.getRow(1).values;
    return sheet.state === "visible" && Array.isArray(values) && matchesHeader(values.slice(1), headers);
  });
  if (matches.length !== 1)
    throw new WorkflowError(`Include exactly one visible worksheet with this column order in row 1. ${headers.join(", ")}.`);
  const records: string[][] = [headers];
  matches[0].eachRow((row, number) => {
    if (number === 1 || !Array.isArray(row.values)) return;
    if (records.length > rowLimit) throw new WorkflowError("Use 1 to 5,000 data rows.");
    const values = row.values;
    if (values.length > headers.length + 1)
      throw new WorkflowError(`Row ${number} has cells beyond the last header.`);
    const cells = headers.map((header, index) => cellValue(values[index + 1], header, number));
    if (cells.some((cell) => cell.trim())) records.push(cells);
  });
  return checkedRows(records, headers);
}

export async function readFinanceFile(file: File, kind: FinanceUploadKind) {
  if (!(file instanceof File) || !file.size || file.size > financeFileLimit)
    throw new WorkflowError("Choose a nonempty CSV, TSV, or Excel file up to 2 MB.");
  const name = file.name.replace(/[\\/\r\n\0]/g, "_").trim();
  const extension = /\.(csv|tsv|xlsx)$/i.exec(name)?.[1]?.toLowerCase();
  if (!extension) throw new WorkflowError("Choose a CSV (.csv), TSV (.tsv), or Excel (.xlsx) file.");
  const filename = `${name.slice(0, -(extension.length + 1)).slice(0, 145)}.${extension}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const headers = kind === "ledger" ? ledgerHeaders : planHeaders;
  if (extension === "xlsx") return { filename, bytes, rows: await workbookRows(bytes, headers) };
  let text: string;
  try {
    const bom = bytes.readUintBE(0, Math.min(bytes.length, 2));
    const encoding = bom === 0xfffe ? "utf-16le" : bom === 0xfeff ? "utf-16be" : "utf-8";
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    throw new WorkflowError("Save the text file as UTF-8 or as UTF-16 with a byte-order mark.");
  }
  return { filename, bytes, rows: delimitedFinanceRows(text, headers, extension === "tsv" ? "\t" : ",") };
}
