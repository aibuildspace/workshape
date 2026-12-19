import dates from "../../tools/hris/data/holidays.json" with { type: "json" };
import { countryFor, jurisdictions } from "./hris-fields";

const calendars: Record<string, Record<string,string>> = dates;
export function calendarDraft(region: string, year: string) {
  const country = countryFor(region);
  if (!country || !jurisdictions.some(j => j.region === region)) return;
  const rows = calendars[region === "GB-WLS" ? "GB-ENG" : region] ?? calendars[country.code];
  if (!rows) return;
  const holidays = Object.entries(rows).filter(([day]) => day.startsWith(year + "-")).map(([day,name]) => ({ day,name }));
  if (holidays.length) return { holidays, source:country.calendar.replace("{year}",year) };
}
