"use client";

import { useState, useTransition } from "react";
import { extractRules, readReference } from "../../app/team/[id]/hr-actions";
import { amount, countries, countryFor, dateField, jurisdictions, references, regions, serviceTemplate, type Rules, type ServicePlan } from "@/lib/hris-fields";
import { calendarDraft } from "@/lib/hris-calendars";
import { HRForm, type Admin, type HRData } from "./hris-controls";
import { WorkspaceDialog } from "./workspace-dialog";

const sources = { holiday: "Public holidays", annual: "Annual leave", personal: "Personal leave", contribution: "Employer contributions" };
const fields = { annual: "Annual weeks", personal: "Personal weeks", contribution: "Employer contribution (%)",
  loading: "Annual leave loading (%)", holidayRate: "Holiday work multiplier" };
const keys = Object.keys(fields) as (keyof typeof fields)[];
type Suggestion = NonNullable<Awaited<ReturnType<typeof extractRules>>["result"]>[number];

export function LeaveReference({region,plan,previous,edit=false}:{region:string;plan?:ServicePlan;previous?:ServicePlan;edit?:boolean}) {
  const country = countryFor(region);
  const template = serviceTemplate(region);
  const schedule = plan ?? template;
  if (!country || !schedule) return null;
  return <details open={!!plan}>
    <summary>{country.name} · Annual leave by service</summary>
    <p>{country.scope} <a href={country.source} className="text-link" target="_blank" rel="noreferrer">Official guidance ↗</a></p>
    <p>Eligible after {schedule.qualifyingMonths} months. {schedule.method==="prorated"
      ? "Prorate by completed months in each service year and round to the nearest day, halves up."
      : `Annual grants require at least ${schedule.attendance}% attendance.`}</p>
    <div className="hr-table hr-rates" tabIndex={0}><table aria-label="Annual leave by service">
      <thead><tr><th>From month</th>{previous && <th>Previous days</th>}<th>Days per year</th></tr></thead>
      <tbody>{schedule.bands.map(({month,days},i)=><tr key={month}><th scope="row">{month}{i===schedule.bands.length-1 && "+"}</th>
        {previous && <td>{previous.bands.find(b=>b.month===month)?.days ?? "—"}</td>}
        <td>{edit ? <input type="number" name={"band"+month} aria-label={`Days from month ${month}`} required
          min={template?.bands[i]?.days ?? 1} max={365} defaultValue={days} /> : days}</td></tr>)}</tbody>
    </table></div>
    <small>{plan ? "HR reviews each credit under Employment. Check opening hours and previous credits." : "Reference only. The final band repeats annually."}</small>
  </details>;
}

function HolidayTable({ rows, change }: { rows:Rules["holidays"]; change?:(rows:Rules["holidays"])=>void }) {
  return <div className="hr-table hr-calendar" tabIndex={0}>
    <table aria-label="Paid holidays">
      <thead><tr><th>Date</th><th>Paid holiday</th>{change && <th>Action</th>}</tr></thead>
      <tbody>{rows.map((row,i) => <tr key={i}>
        <td>{change ? <input aria-label={`Holiday date ${i+1}`} type="date" required value={row.day}
          onChange={e=>change(rows.map((h,j)=>j===i ? {...h,day:e.target.value} : h))} /> : row.day}</td>
        <td>{change ? <input aria-label={`Holiday name ${i+1}`} required maxLength={150} value={row.name}
          onChange={e=>change(rows.map((h,j)=>j===i ? {...h,name:e.target.value} : h))} /> : row.name}</td>
        {change && <td><button type="button" className="text-link" aria-label={`Remove holiday ${i+1}`}
          onClick={()=>change(rows.filter((_,j)=>i!==j))}>Remove</button></td>}
      </tr>)}</tbody>
    </table>
  </div>;
}

function RuleEditor({ data, admin, region, ai }: { data: HRData; admin: Admin; region: string; ai: boolean }) {
  const prior = admin.policies.find(p => p.region === region && p.state === "approved");
  const country = countryFor(region);
  const au = regions.some(s => region === "AU-" + s);
  const schedule = prior?.rules.service ?? serviceTemplate(region);
  const [useService,setUseService] = useState(!!prior?.rules.service);
  const [rates, setRates] = useState<Record<string,number | string>>(() =>
    Object.fromEntries(keys.map(k => [k,prior?.rules[k] ?? country?.[k] ?? ""])));
  const [holidays,setHolidays] = useState<Rules["holidays"]>(prior?.rules.holidays ?? []);
  const [paste,setPaste] = useState("");
  const [source,setSource] = useState(prior?.rules.source ?? country?.source ?? "");
  const [text,setText] = useState("");
  const [note,setNote] = useState("");
  const [year,setYear] = useState(data.today.slice(0,4));
  const [type,setType] = useState("holiday");
  const [pending,start] = useTransition();
  const [feedback,setFeedback] = useState("");
  const [suggestions,setSuggestions] = useState<Suggestion[]>([]);
  const draft = calendarDraft(region,year);
  function addDates(rows:Rules["holidays"]) {
    if (rows.some(row=>!dateField.safeParse(row.day).success || !row.name || row.name.length>150) ||
        new Set(rows.map(row=>row.day)).size!==rows.length) {
      setFeedback("Use one unique YYYY-MM-DD date and a holiday name of up to 150 characters per line.");
      return;
    }
    const added = rows.filter(h=>!holidays.some(old=>old.day===h.day));
    setHolidays([...holidays,...added].sort((a,b)=>a.day.localeCompare(b.day)));
    setFeedback(`Added ${added.length} dates. Kept existing entries. Check local exceptions before submitting.`);
    return true;
  }
  function load() {
    setFeedback(""); setSuggestions([]);
    start(async () => {
      const response = await readReference(data.domainId,{ region, type, year: Number(year) })
        .catch(() => ({ result:undefined, error:"Connection interrupted. Retry or enter the details manually." }));
      const result = response.result;
      if (!result) { setFeedback(response.error ?? "Check the source."); return; }
      setSource(result.source); setText(result.excerpt);
      if (type !== "holiday") { setFeedback("Review the excerpt below and check the source for exceptions."); return; }
      const rows = holidays.filter(h => !h.day.startsWith(year + "-"));
      setHolidays([...rows,...result.holidays].sort((a,b)=>a.day.localeCompare(b.day)));
      setFeedback(`Loaded ${result.holidays.length} dates. Check the source for local and partial holidays. ${result.skipped.length ? "Skipped " + result.skipped.join(" · ") : ""}`);
      setNote(`Fair Work full-day calendar for ${region}, ${year}. Checked ${data.today}.`);
    });
  }
  function suggest() {
    setFeedback(""); setSuggestions([]);
    start(async () => {
      const response = await extractRules(data.domainId,{ region, text })
        .catch(() => ({ result:undefined, error:"Connection interrupted. Retry or enter the details manually." }));
      setSuggestions(response.result ?? []);
      if (!response.result?.length) setFeedback(response.error ?? "No supported changes found. Check the source manually.");
    });
  }
  const blocker = paste.trim() ? "Add or clear the pasted dates first." :
    useService && Number(rates.annual)!==0 ? "Set annual weeks to zero to avoid double accrual." : undefined;
  return <HRForm data={data} disabled={pending} blocker={blocker}
    label="Submit for review" build={v => ({ operation:"propose", region, effective:v.effective,
    base:prior?.id ?? null, rules:{ currency:v.currency, annual:Number(v.annual), personal:Number(v.personal),
      contribution:Number(v.contribution), loading:Number(v.loading), holidayRate:Number(v.holidayRate),
      cap:v.cap ? Number(v.cap) : null, source, published:v.published || null, evidence:note,
      ...(useService && schedule && { service:{...schedule,bands:schedule.bands.map(({month})=>({month,days:Number(v["band"+month])}))} }),
      holidays } })}>
    {country && <p className="muted">{country.guidance} <a className="text-link" target="_blank" rel="noreferrer" href={country.source}>Leave reference ↗</a></p>}
    {schedule && <label><input type="checkbox" checked={useService} onChange={e=>setUseService(e.target.checked)} />
      Use service-based annual leave with zero annual weeks</label>}
    <LeaveReference region={region} plan={useService ? schedule : undefined} previous={prior?.rules.service} edit={useService} />
    <div className="hr-grid">
      <label>Effective from<input name="effective" required type="date" min={prior?.effective}
        defaultValue={prior ? (prior.effective > data.today ? prior.effective : data.today) : data.today.slice(0,4) + "-01-01"} /></label>
      <label>Currency<input name="currency" required pattern="[A-Z]{3}" readOnly={!!prior || !!country} defaultValue={prior?.rules.currency ?? country?.currency ?? ""} /></label>
    </div>
    <div className="hr-table hr-rates" tabIndex={0}><table aria-label="Leave and pay rules">
      <thead><tr><th>Rule</th>{prior && <th>Approved</th>}<th>Proposed</th></tr></thead>
      <tbody>{keys.map(k => <tr key={k}><th scope="row">{fields[k]}</th>{prior && <td>{prior.rules[k]}</td>}
        <td><input aria-label={fields[k]} type="number" name={k} required step="0.01" placeholder="Enter value"
          min={k==="annual" ? country?.minimumAnnual ?? 0 : k==="personal" ? country?.minimumPersonal ?? 0 : k==="holidayRate" ? 1 : 0}
          max={k==="annual" || k==="personal" ? 52 : k==="holidayRate" ? 10 : 100}
          value={rates[k]} onChange={e => setRates({...rates,[k]:e.target.value})} /></td></tr>)}
        {country?.allowCap !== false && <tr><th scope="row">Annual carryover limit (hours)</th>{prior && <td>{prior.rules.cap ?? "Unlimited"}</td>}
          <td><input aria-label="Annual carryover limit (hours)" type="number" min="0" name="cap" step="0.01" placeholder="Unlimited" defaultValue={prior?.rules.cap ?? ""} /></td></tr>}
      </tbody></table></div>
    <small>Enter verified rates. Zero weeks means no automatic accrual. Contributions are a flat estimate on gross pay.</small>
    <div className="hr-row"><label>Calendar year<input type="number" min={2020} max={2100} value={year} onChange={e => setYear(e.target.value)} /></label>
      {draft && <button type="button" className="button button-secondary" onClick={()=>{
        addDates(draft.holidays);
        if (!prior && source===country?.source) setSource(draft.source);
      }}>Add {year} dates</button>}
    </div>
    {draft && <small><a className="text-link" href={draft.source} target="_blank" rel="noreferrer">Calendar source ↗</a> · {draft.holidays.length} suggested dates. Keep only full days paid separately from leave.</small>}
    {au && <fieldset disabled={pending} className="hr-reference">
      <strong>Fair Work Ombudsman</strong>
      <div className="hr-grid">
        <label>Official reference<select value={type} onChange={e => setType(e.target.value)}>
          {Object.entries(sources).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <button type="button" className="button button-secondary" onClick={load}>{pending ? "Checking…" : "Check Fair Work"}</button>
      <small>Checking holidays replaces that year in this draft. Review all full-day dates before submitting.</small>
      <div className="button-group">{Object.entries(references).map(([k,url]) => <a className="text-link" target="_blank" rel="noreferrer" key={k}
        href={url}>{sources[k as keyof typeof sources]} ↗</a>)}</div>
    </fieldset>}
    {feedback && <p role="status" className="notice">{feedback}</p>}
    {!!holidays.length && <HolidayTable rows={holidays} change={setHolidays} />}
    <button type="button" className="button button-secondary" onClick={()=>setHolidays([...holidays,{day:"",name:""}])}>Add holiday</button>
    <details><summary>Paste holiday dates</summary>
      <label>Public holidays · one per line<textarea rows={4} placeholder="2027-01-01 New Year’s Day" value={paste} onChange={e=>setPaste(e.target.value)} /></label>
      <button type="button" className="button button-secondary" disabled={!paste.trim()} onClick={()=>{
        const rows = paste.split("\n").map(row=>row.trim()).filter(Boolean).map(row=>({day:row.slice(0,10),name:row.slice(10).trim()}));
        if (addDates(rows)) setPaste("");
      }}>Add pasted dates</button>
    </details>
    <label>Source URL<input type="url" required value={source} onChange={e => setSource(e.target.value)} /></label>
    <label>Source publication date (optional)<input type="date" name="published" /></label>
    <details open={!!text || undefined}><summary>Review public text with AI</summary>
      <label>Public excerpt<textarea rows={5} maxLength={12000} value={text} onChange={e => { setText(e.target.value); setSuggestions([]); }} /></label>
      <p className="muted">{ai ? "Only the excerpt and region go to the provider. Exclude employee information." : "AI unavailable. Enter the values and evidence manually."}</p>
      <button type="button" className="button button-secondary" disabled={!ai || pending} onClick={suggest}>Suggest changes</button>
      {suggestions.map((s,i) => <div className="hr-reference" key={i}><strong>{s.field === "holiday" ? s.day + " " + s.name : fields[s.field] + " · " + s.value}</strong>
        <p>{s.evidence}</p>
        <button type="button" className="button button-secondary" onClick={() => {
          if (s.field === "holiday") addDates([{day:s.day!,name:s.name!}]);
          else setRates({...rates,[s.field]:s.value!});
          setNote([note,s.evidence].filter(Boolean).join("\n"));
          setSuggestions(suggestions.filter(item => item !== s));
        }}>Use in draft</button></div>)}
    </details>
    <label>Evidence and change summary<textarea required minLength={3} maxLength={500} rows={3} value={note} onChange={e => setNote(e.target.value)} /></label>
    <small>Check the rates, dates and source. Only the function owner can activate a proposal.</small>
  </HRForm>;
}

export function HRRules({ data, admin, ai }: { data: HRData; admin: Admin; ai: boolean }) {
  const [selection,setSelection] = useState("AU-NSW");
  const [custom,setCustom] = useState("");
  const region = selection || custom;
  const existing = [...new Set(admin.policies.map(p=>p.region))];
  const extra = existing.filter(code=>!jurisdictions.some(j=>j.region===code));
  const active = existing.map(code=>admin.policies.find(p=>p.region===code && p.state==="approved" && p.effective<=data.today))
    .filter(p=>p!==undefined);
  return <>
    <div className="hr-row"><h2>Country rules & holidays</h2>
      <WorkspaceDialog title="Propose rules" primaryTrigger>
        <label>Country and region<select value={selection} onChange={e=>setSelection(e.target.value)}>
          {countries.map(c=><optgroup key={c.code} label={c.name}>
            {jurisdictions.filter(j=>j.country===c.code).map(j=><option key={j.region} value={j.region}>{j.name==="National" ? c.name : j.name} · {j.region}</option>)}
          </optgroup>)}
          {extra.map(code=><option key={code}>{code}</option>)}
          <option value="">Custom region…</option>
        </select></label>
        {!selection && <label>Region code<input value={custom} placeholder="NZ-AUK" onChange={e=>setCustom(e.target.value.toUpperCase())} /></label>}
        {/^[A-Z]{2}-[A-Z0-9]{1,12}$/.test(region) && <RuleEditor key={region + admin.policies.length} region={region} data={data} admin={admin} ai={ai} />}
      </WorkspaceDialog></div>
    {active.length>0 && <div className="hr-table" tabIndex={0}><table aria-label="Current rules">
      <thead><tr><th>Region</th><th>Effective</th><th>Currency</th>{keys.map(k=><th key={k}>{fields[k]}</th>)}<th>Carryover (h)</th><th>Holidays</th></tr></thead>
      <tbody>{active.map(p=><tr key={p.id}><th scope="row">{p.region} · v{p.id}</th><td>{p.effective}</td><td>{p.rules.currency}</td>
        {keys.map(k=><td key={k}>{k==="annual" && p.rules.service ? "By service" : p.rules[k]}</td>)}<td>{p.rules.cap ?? "Unlimited"}</td><td>{p.rules.holidays.length}</td></tr>)}</tbody>
    </table></div>}
    {!admin.policies.length && <div className="panel empty"><h3>Add your first region</h3>
      <p>Check leave and payroll rules, load public holidays and approve a version before adding employment records.</p></div>}
    {admin.policies.slice().sort((a,b) => Number(b.state==="pending") - Number(a.state==="pending") || b.id-a.id).map(p => {
      const r = p.rules, before = admin.policies.find(v => v.id === p.base)?.rules;
      const previous = before?.holidays ?? [];
      const diff = (a: Rules["holidays"],b: Rules["holidays"]) => a.filter(h => !b.some(x => x.day === h.day && x.name === h.name));
      return <details key={p.id + p.state} className="panel hr-panel" open={p.state === "pending"}>
        <summary>{p.region} · v{p.id} · {p.state} · from {p.effective}</summary>
        <p>{p.author} · {p.created.slice(0,10)} {p.reviewer && ` · Reviewed by ${p.reviewer} on ${p.reviewed?.slice(0,10)}`}</p>
        <p><a href={r.source} target="_blank" rel="noreferrer" className="text-link">{r.source} ↗</a> {r.published}</p>
        <p>{r.evidence}</p>
        <div className="hr-table hr-rates" tabIndex={0}><table aria-label={`Rules version ${p.id}`}>
          <thead><tr><th>Rule</th>{before && <th>Previous</th>}<th>{r.currency} · v{p.id}</th></tr></thead>
          <tbody>{keys.map(k=><tr key={k}><th scope="row">{fields[k]}</th>{before && <td>{before[k]}</td>}
            <td>{before && before[k]!==r[k] ? <strong>{r[k]}</strong> : r[k]}</td></tr>)}
            <tr><th scope="row">Annual carryover (h)</th>{before && <td>{before.cap ?? "Unlimited"}</td>}<td>{r.cap ?? "Unlimited"}</td></tr>
          </tbody></table></div>
        {r.service && <LeaveReference region={p.region} plan={r.service} previous={before?.service} />}
        {before?.service && !r.service && <p>Service-based annual leave removed.</p>}
        <details><summary>Calendar · {r.holidays.length} holidays</summary><HolidayTable rows={r.holidays} /></details>
        {p.impact && <>
          {diff(r.holidays,previous).map(h => <p key={"add"+h.day}>+ {h.day} · {h.name}</p>)}
          {diff(previous,r.holidays).map(h => <p key={"remove"+h.day}>− {h.day} · {h.name}</p>)}
          <p>{p.impact.affected} affected · Estimated liability change at {p.impact.asOf} {amount(p.impact.liabilityDelta,r.currency)}
            {" · "}Weekly contribution change on rostered base pay {amount(p.impact.contributionDelta,r.currency)}</p>
          {p.impact.blocker && <p className="form-error">{p.impact.blocker}</p>}
          {admin.owner ? <div className="button-group">{[true,false].map(approve => approve && p.impact!.blocker ? null :
            <HRForm key={String(approve)} data={data} secondary={!approve} label={approve ? "Approve rules" : "Reject proposal"}
              build={() => ({ operation:"decide", id:p.id, approve, impact:p.impact!.fingerprint })} />)}</div> : <p>Awaiting function owner review.</p>}
        </>}
      </details>;
    })}
  </>;
}
