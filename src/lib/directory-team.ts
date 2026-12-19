export function teamName(value: string) {
  return value.trim().replace(/\s+/g, " ").normalize("NFC");
}

export function teamKey(value: string) {
  return teamName(value).toLowerCase();
}
