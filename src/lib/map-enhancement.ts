// Only a direct edit request can switch out of table chat or start a revision.
// Questions about how to improve a process stay in the normal conversation.
const command = /^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:complete|finish|update|continue|enhance|improve|refine|streamline|optimise|optimize)\s+([^.!?]{0,180}?\b(?:process(?: map)?|workflow|map)\b)(.*)$/is;

const lookup = /^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:open|show(?: me)?|find|view|take me to)\s+([^.!?]{0,180}?\b(?:process(?: map)?|workflow|map)\b)((?:\s+(?:in|for|named|called)\s+[^.!?]+)?[.!?]?)$/i;

export function mapEnhancement(message: string) {
  return parseRequest(command.exec(message.trim()));
}

export function mapLookup(message: string) {
  return parseRequest(lookup.exec(message.trim()));
}

function parseRequest(match: RegExpExecArray | null) {
  if (!match || /\b(?:app|request form|table|tool|agent)\b/i.test(match[1])) return;
  const suffix = match[2].trim();
  const title = match[1].replace(/^(?:the|our|my)\s+/i, "");
  const named = /^(?:named|called)\s+([^,.!?\n]+)/i.exec(suffix);
  if (named) return { title: named[1], department: undefined };
  const department = /^(?:in|for)\s+([^,.!?\n]+)/i.exec(suffix)?.[1];
  return { title, department };
}

function mapTitle(value: string) {
  return value.toLowerCase().replace(/["“”]/g, "").replace(/[-_\s]+/g, " ").replace(/\b(?:process(?: map)?|workflow|map)$/, "").trim();
}

export function matchingMaps<T extends { id: string; domainId: string; name: string }>(
  request: { title: string; department?: string }, departments: readonly { id: string; name: string }[],
  maps: readonly T[], currentMapId?: string,
) {
  const department = request.department?.trim().toLowerCase();
  const allowed = new Set(departments.filter(({ name }) => !department || name.toLowerCase() === department).map(({ id }) => id));
  const title = mapTitle(request.title);
  const current = !title || title === "this" || title === "current";
  return maps.filter((map) => allowed.has(map.domainId) && (current ? map.id === currentMapId : mapTitle(map.name) === title));
}
