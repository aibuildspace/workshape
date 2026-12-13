export const chatFileExtensions = [".pdf", ".docx", ".xlsx", ".csv", ".txt"];
export const chatFileCount = 3;
export const chatFileBytes = 4 * 1024 * 1024;

export function chatFileError(files: readonly Pick<File, "name" | "size">[]) {
  if (files.length > chatFileCount) return "Attach up to 3 files per message.";
  if (files.some(({ name }) => !chatFileExtensions.some((extension) => name.toLowerCase().endsWith(extension))))
    return "Choose a PDF, Word (.docx), Excel (.xlsx), CSV, or text file.";
  if (files.some(({ size }) => size === 0)) return "Choose nonempty files.";
  if (files.reduce((total, { size }) => total + size, 0) > chatFileBytes) return "Attachments must be 4 MB or less in total.";
  return null;
}
