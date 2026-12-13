function searchPattern(query: string) {
  const term = query.trim();
  return term ? new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu") : null;
}

export function chatTextMatches(text: string, query: string) {
  return searchPattern(query)?.test(text) ?? false;
}

export function chatMessageMatches(messages: readonly { content: string }[], query: string) {
  return messages.flatMap((message, index) => chatTextMatches(message.content, query) ? [index] : []);
}

export function chatSearchPreview(text: string, query: string) {
  const match = searchPattern(query)?.exec(text);
  if (!match) return text;
  const start = Math.max(0, match.index - 35);
  const end = Math.min(text.length, Math.max(start + 150, match.index + match[0].length + 35));
  return `${start ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

export function chatSearchParts(text: string, query: string): { text: string; match: boolean }[] {
  const pattern = searchPattern(query);
  if (!pattern) return [{ text, match: false }];
  const parts: { text: string; match: boolean }[] = [];
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > start) parts.push({ text: text.slice(start, match.index), match: false });
    parts.push({ text: match[0], match: true });
    start = match.index + match[0].length;
  }
  if (start < text.length) parts.push({ text: text.slice(start), match: false });
  return parts;
}
