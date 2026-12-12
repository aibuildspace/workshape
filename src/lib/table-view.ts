export const tablePageSizes = [25, 50, 100] as const;
export const tableIdentifier = /^[a-z][a-z0-9_]{0,62}$/;

export function tableTitle(name: string) {
  return name.replace(/_/g, " ").replace(/\bid\b/g, "ID").replace(/^./, (letter) => letter.toUpperCase());
}

export function tableValue(value: unknown) {
  if (value === null || value === undefined) return "—";
  if (value === "") return "Empty";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function spreadsheetColumn(index: number) {
  let column = "";
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
    column = String.fromCharCode(65 + (number - 1) % 26) + column;
  }
  return column;
}
