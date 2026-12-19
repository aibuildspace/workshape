import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { defaultAiModel } from "./ai-model-routing";
import { generateTracedText, traceAiSpan } from "./ai-model-trace";
import { aiModel } from "./ai-provider";
import { hrAccess } from "./hris";
import { holidayUrl, references, regionField, regions } from "./hris-fields";
import { libraryToolManifest } from "./tool-manifests";
import { WorkflowError } from "./workflow";

export const sourceInput = z.strictObject({ region: regionField, year: z.number().int().min(2020).max(2100),
  type: z.enum(["annual","personal","contribution","holiday"]) });
const plain = (html: string) => html.replace(/<[^>]+>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&amp;/g,"&")
  .replace(/&#039;|&rsquo;/g,"’").replace(/\s+/g," ").trim();

export async function checkReference(actor: Actor, domainId: string, raw: unknown) {
  hrAccess(actor,domainId,true);
  const parsed = sourceInput.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose an Australian region and year.");
  const { region,year,type } = parsed.data;
  const state = regions.find(s => "AU-" + s === region);
  if (!state) throw new WorkflowError("Choose an Australian state or territory. For other countries enter your source manually.");
  const source = type === "holiday" ? holidayUrl(year) : references[type];
  const response = await fetch(source,{ cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new WorkflowError("Could not read that year or reference. Check the official page and enter it manually.");
  const html = await response.text();
  hrAccess(actor,domainId,true);
  if (type !== "holiday") {
    const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
    const excerpt = [...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(m => plain(m[1]))
      .filter(text => /weeks?|days?|hours|earnings|superannuation|%/i.test(text)).join("\n").slice(0,10000);
    if (!excerpt) throw new WorkflowError("No reference text found. Check the source manually.");
    return { source, excerpt, holidays: [], skipped: [] as string[] };
  }
  const anchor = new RegExp(`\\b(?:id|name)=["']${state}["']`,"i");
  const section = html.split(anchor)[1]?.split(/<h2\b/i)[0] ?? "";
  const months = "January February March April May June July August September October November December".split(" ");
  const holidays: { day: string; name: string }[] = [], skipped: string[] = [];
  for (const item of section.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const text = plain(item[1]);
    const match = text.match(/^\w+day (\d{1,2}) (\w+): (.+)$/);
    if (!match || !months.includes(match[2]) || /part.day|\d\s*(am|pm)|regional|only|except|half.day|\b(areas?|districts?|regions?|parts|municipalities)\b/i.test(text)) {
      skipped.push(text); continue;
    }
    const day = [year, String(months.indexOf(match[2]) + 1).padStart(2,"0"), match[1].padStart(2,"0")].join("-");
    holidays.push({ day, name: match[3] });
  }
  if (!holidays.length) throw new WorkflowError("No full-day dates found. Review the source manually.");
  return { source, excerpt: "", holidays, skipped };
}

export const excerptInput = z.strictObject({ region: regionField, text: z.string().trim().min(10).max(12000) });
const schema = z.strictObject({ suggestions: z.array(z.strictObject({
  field: z.enum(["annual","personal","contribution","holiday"]), value: z.number().nullable(),
  day: z.string().nullable(), name: z.string().nullable(), evidence: z.string().min(5).max(400),
})).max(25) });

export async function suggestRules(actor: Actor, domainId: string, raw: unknown, signal: AbortSignal) {
  hrAccess(actor,domainId,true);
  const parsed = excerptInput.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Supply a region and 10–12,000 characters of public reference text.");
  const skill = libraryToolManifest("hris").skills.policy;
  const model = defaultAiModel();
  const { result } = await runTracedAi(actor,"setup",domainId,async () => {
    const { output } = await generateTracedText({ model: aiModel(model), output: Output.object({ schema }),
      system: skill.instructions.join(" "), prompt: JSON.stringify(parsed.data), abortSignal: signal, maxRetries: 0 });
    return traceAiSpan("check_evidence",() => {
      hrAccess(actor,domainId,true);
      for (const item of output.suggestions) {
        const measurement = item.field === "contribution" ? /(\d+(?:\.\d+)?)\s*(?:%|per cent\b|percent\b)/gi : /(\d+(?:\.\d+)?)\s*weeks?\b/gi;
        const valid = item.field === "holiday" ? z.iso.date().safeParse(item.day).success && item.name &&
          item.evidence.includes(item.name) && item.evidence.includes(item.day!) :
          item.value !== null && item.value >= 0 && item.value <= (item.field === "contribution" ? 100 : 52) &&
          [...item.evidence.matchAll(measurement)].some(match => Number(match[1]) === item.value);
        if (!valid || !parsed.data.text.includes(item.evidence))
          throw new WorkflowError("A proposed change could not be verified against the excerpt. Check it manually.",502);
      }
      return output.suggestions;
    });
  },{ modelRoute: () => ({ model, guidance: null, promptVersion: skill.prompt_version }) });
  return result;
}
