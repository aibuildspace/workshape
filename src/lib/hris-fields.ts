import { z } from "zod";
import countries from "../../tools/hris/data/countries.json" with { type: "json" };
import locations from "../../tools/hris/data/regions.json" with { type: "json" };

export { countries };
export const regions = Object.keys(locations.AU);
export const countryFor = (region: string) => countries.find(c => region.startsWith(c.code + "-"));
export const jurisdictions = countries.flatMap(country =>
  Object.entries(locations[country.code as keyof typeof locations]).map(([code,name]) => ({
    region: country.code + "-" + code, name, country: country.code,
  })));
export const categories = ["Annual", "Personal", "Unpaid", "On site", "Remote", "Absent"] as const;
export const leaveTypes = ["Annual", "Personal"] as const;
export const employmentTypes = ["Full-time", "Part-time", "Casual"] as const;
export const dateField = z.iso.date().min(10).refine(s => s >= "1900-01-01" && s <= "2200-12-31");
const id = z.number().int().positive();
const number = z.number().nonnegative();
const hours = number.max(100000);
const pay = number.max(10000000).refine(n => Math.abs(Math.round(n * 100) - n * 100) < 0.000001);
const reason = z.string().trim().min(3).max(500);
export const regionField = z.string().regex(/^[A-Z]{2}-[A-Z0-9]{1,12}$/);
const servicePlan = z.strictObject({
  method:z.enum(["anniversary","prorated"]), qualifyingMonths:number.int().max(12),
  attendance:number.max(100).nullable(), weeklyDays:number.int().max(7).nullable(), weeklyHours:number.max(168).nullable(),
  bands:z.array(z.strictObject({month:number.int().max(1200),days:number.int().positive().max(365)})).min(1).max(100),
});
export type ServicePlan = z.infer<typeof servicePlan>;
export function serviceTemplate(region:string) {
  const plan = countryFor(region)?.service;
  return plan && servicePlan.parse(plan);
}
export const ruleFields = z.strictObject({
  service:servicePlan.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/), annual: number.max(52), personal: number.max(52),
  contribution: number.max(100), loading: number.max(100), holidayRate: number.max(10).min(1),
  cap: hours.nullable(), holidays: z.array(z.strictObject({ day: dateField, name: z.string().trim().min(1).max(150) })).max(500),
  source: z.string().trim().max(500).regex(/^https:\/\/[^\s]+$/).refine(value => {
    try { const url = new URL(value); return !url.username && !url.password; } catch { return false; }
  }),
  published: dateField.nullable(), evidence: reason,
});
export type Rules = z.infer<typeof ruleFields>;
const terms = z.strictObject({
  type: z.enum(employmentTypes), rate: pay.refine(n => n > 0 && n <= 100000),
  schedule: z.array(number.max(24)).length(7).refine(a => a.some(Boolean)),
  annual: hours, personal: hours, role: z.string().trim().min(1).max(100),
});
export type Terms = z.infer<typeof terms>;
export const period = z.strictObject({ userId: z.uuid(), start: dateField, end: dateField, deductions: pay });
export const hrCommand = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("propose"), region: regionField, effective: dateField, rules: ruleFields, base: id.nullable() }),
  z.strictObject({ operation: z.literal("decide"), id, approve: z.boolean(), impact: z.string().max(100) }),
  z.strictObject({ operation: z.literal("terms"), userId: z.uuid(), region: regionField, effective: dateField, base: id.nullable(), terms }),
  z.strictObject({ operation: z.literal("adjust"), userId: z.uuid(), effective: dateField, kind: z.enum(leaveTypes),
    hours: z.number().min(-100000).max(100000).refine(n => !!n), reason, requestKey: z.uuid() }),
  z.strictObject({ operation:z.literal("grant"), userId:z.uuid(), asOf:dateField, verified:z.literal(true),
    fingerprint:z.string().length(64), requestKey:z.uuid() }),
  z.strictObject({ operation: z.literal("submit"), kind: z.enum(categories), start: dateField, end: dateField,
    hours: number.max(24), requestKey: z.uuid() }),
  z.strictObject({ operation: z.literal("letter"), userId: z.uuid(), title: z.string().trim().min(1).max(150),
    body: z.string().trim().min(3).max(10000), requestKey: z.uuid() }),
  z.strictObject({ operation: z.literal("correct"), id, reason }),
  z.strictObject({ operation: z.literal("cancel"), id, state: z.enum(["approved", "pending"]) }),
  z.strictObject({ operation: z.literal("review"), id, approve: z.boolean(), note: z.string().trim().max(500) }),
  z.strictObject({ operation: z.literal("issue"), ...period.shape, payDate: dateField, fingerprint: z.string().length(64) }),
  z.strictObject({ operation: z.literal("handoff"), id, replacement:z.uuid().optional() }),
]);
export type Command = z.infer<typeof hrCommand>;
export type Kind = typeof categories[number];
export type State = "pending" | "approved" | "declined" | "cancelled";
export const isWork = (kind: Kind) => kind === "On site" || kind === "Remote";
export const isPaidLeave = (kind: Kind) => kind === "Annual" || kind === "Personal";
export const round = (n: number) => Math.round(n * 100) / 100;
export const nextDay = (day: string, distance = 1) => new Date(Date.parse(day) + 86400000 * distance).toISOString().slice(0, 10);
// Storage stays in hundredths, including historical statements with fractional amounts.
export const currencyDigits = (currency: string) => countries.find(c => c.currency === currency)?.digits ?? 2;
export function moneyRound(hundredths: number, currency: string) {
  const unit = 10 ** (2 - currencyDigits(currency));
  return Math.round(hundredths / unit) * unit;
}
export const amount = (cents: number, currency: string) =>
  currency + " " + (cents / 100).toFixed(cents % 100 ? 2 : currencyDigits(currency));
export const references = {
  annual: "https://www.fairwork.gov.au/leave/annual-leave",
  personal: "https://www.fairwork.gov.au/leave/sick-and-carers-leave/paid-sick-and-carers-leave",
  contribution: "https://www.fairwork.gov.au/pay-and-wages/tax-and-superannuation",
  holiday: "https://www.fairwork.gov.au/employment-conditions/public-holidays/not-working-on-public-holidays",
};
export const holidayUrl = (year: number) => "https://www.fairwork.gov.au/employment-conditions/public-holidays/" + year + "-public-holidays";
