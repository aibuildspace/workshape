type CatalogEntry = { id: string; name: string; purpose: string };

const commonWords = new Set([
  "a", "an", "and", "app", "are", "can", "could", "do", "find", "for", "form", "get", "have",
  "help", "how", "i", "is", "it", "make", "me", "my", "need", "of", "please", "process",
  "request", "should", "submit", "the", "there", "to", "use", "want", "what", "which", "with", "would",
]);

function terms(text: string) {
  const words = text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.map((word) => word.length > 3 ? word.replace(/(?<!s)s$/, "") : word)
    .filter((word) => !commonWords.has(word)));
}

function matches(words: Set<string>, text: string) {
  return [...terms(text)].filter((word) => words.has(word)).length;
}

export function findHomeRequestForm(question: string, catalog: CatalogEntry[]) {
  const query = question.toLowerCase();
  if (/\b(?:status|track|check on|progress)\b/.test(query) && /\b(?:my|case|submitted|existing)\b/.test(query)) {
    return { answer: "Open the work queue to check the status of a submitted request.", links: [], showWorkQueue: true };
  }
  if (!catalog.length) {
    return { answer: "There are no published request forms yet. Forms will appear here after an HR owner publishes them.", links: [] };
  }

  const words = terms(query);
  const browse = /\b(?:list|show|browse)\s+(?:me\s+)?(?:all\s+)?(?:the\s+)?(?:apps|forms|processes)\b/.test(query) ||
    /\b(?:apps|forms|processes)\s+(?:are\s+)?available\b/.test(query);
  const selected = browse ? catalog : catalog.map((entry) => ({
    entry, score: 3 * matches(words, entry.name) + matches(words, entry.purpose),
  })).filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
    .map(({ entry }) => entry);

  return {
    answer: browse ? "Here are some published request forms." : selected.length
      ? "These published forms match your search." : "No published form matched. Try a form name or a more specific keyword.",
    links: selected.slice(0, 3).map(({ id, name }) => ({ id, name })),
  };
}
