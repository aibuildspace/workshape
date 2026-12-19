"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { reviewPay } from "../../app/team/[id]/hr-actions";
import { amount, categories, currencyDigits, employmentTypes, isWork, leaveTypes, moneyRound, nextDay, round, type Kind } from "@/lib/hris-fields";
import type { Entry } from "@/lib/hris-calculations";
import { HRForm, type HRData, type Person, type Admin } from "./hris-controls";
import { HRRules, LeaveReference } from "./hris-rules";
import { WorkspaceDialog } from "./workspace-dialog";
import "./hris.css";

const week = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const weekHours = (a: number[]) => round(a.reduce((n,h) => n+h,0));
const hours = (e: Entry) => weekHours(Object.values(e.days));
const span = (start: string,end: string) => start === end ? start : start + " – " + end;

function Summary({ person }: { person: Person }) {
  return person.balance && <div className="hr-grid">
    {leaveTypes.map(k => {
      const field = k === "Annual" ? "annual" : "personal";
      const pending = person.pending[k];
      return <div className="panel hr-panel" key={k}><small>{k} leave</small><strong className="hr-value">{person.balance![field]} h</strong>
        <small>{round(pending)} h pending · {person.projected?.[field]} h in 90 days including bookings</small></div>;
    })}
  </div>;
}

function EntryCard({ entry: e, data, name }: { entry: Entry; data: HRData; name?: string }) {
  const conflicts = name && !isWork(e.kind) ? data.team.filter(p => p.id !== e.userId && p.entries.some(other =>
    !isWork(other.kind) && ["pending","approved"].includes(other.state) && Object.keys(e.days).some(d => other.days[d]))).map(p=>p.name) : [];
  return <article className="panel hr-panel" id={"hr-entry-" + e.id}>
    <div className="hr-row"><h3>{name && name + " · "}{e.kind} · {hours(e)} h</h3><span className="team-status" data-overdue={e.state === "pending"}>{e.state}</span></div>
    <p>{span(e.start,e.end)}</p>
    {conflicts.length > 0 && e.state === "pending" && <p className="hr-warning">Also away or requesting leave · {conflicts.join(", ")}</p>}
    <details><summary>Hours and history</summary>
      {Object.entries(e.days).map(([date,h]) => <div key={date}>{date} · {h} h</div>)}
      <small>Submitted {e.submitted.slice(0,10)} {e.decided && " · Reviewed " + e.decided.slice(0,10)} {e.cancelled && " · Cancelled " + e.cancelled.slice(0,10)}</small>
    </details>
    {e.decision && <p>{e.decision}</p>}
    {e.correction && <p>Returned for correction · {e.correction}</p>}
    {name && e.state === "approved" && <WorkspaceDialog title="Return for correction" subtitle={name}>
      <HRForm data={data} label="Cancel approved entry" build={v => ({ operation:"correct", id:e.id, reason:v.reason })}>
        <p>{e.kind} · {span(e.start,e.end)} · {hours(e)} h</p>
        <p>Remove these hours from the ledger so the employee can resubmit. Issued periods are locked.</p>
        <label>Reason for employee<input required minLength={3} maxLength={500} name="reason" /></label>
      </HRForm></WorkspaceDialog>}
    {name && e.state === "pending" && <HRForm data={data} label="Record decision"
      build={v => ({operation:"review", id:e.id, approve:v.decision === "approve", note:v.note})}>
      <div className="hr-grid"><label>Decision<select name="decision" required defaultValue=""><option value="">Choose…</option>
        <option value="approve">Approve</option><option value="decline">Decline</option></select></label>
        <label>Note to employee<input name="note" maxLength={500} /></label></div>
    </HRForm>}
    {!name && (e.state === "pending" || (e.state === "approved" && e.start > data.today)) &&
      <WorkspaceDialog title="Cancel request"><HRForm data={data} label="Confirm cancellation"
        build={() => ({ operation:"cancel", id:e.id, state:e.state })}><p>{e.kind} · {span(e.start,e.end)} · {hours(e)} h</p></HRForm></WorkspaceDialog>}
  </article>;
}

function Statements({ person, data, hr }: { person: Person; data: HRData; hr?: boolean }) {
  return <>{person.statements.map(s => <details className="panel hr-panel" key={s.id}>
    <summary>Pay statement · {span(s.start,s.end)} · {amount(s.net,s.currency)} net</summary>
    <p>Pay date {s.payDate} · Issued by {s.author} on {s.created.slice(0,10)}</p>
    <PayLines pay={s} />
    {hr && (s.batchId && !s.reversed ? <Link className="text-link" href={"/payroll/" + data.domainId+"?batch="+s.batchId}>Open Payroll · {s.batchRef}</Link> :
      data.admin?.payrollInstalled ? <HRForm data={data} label="Create Payroll draft" build={() => ({ operation:"handoff", id:s.id, replacement:s.batchId ?? undefined })}>
        {s.reversed===1 && <label><input type="checkbox" required /> I checked the previous reversal and any external payment before replacing the batch.</label>}
        <small>Create a {s.currency} draft for one payee. Finance will review earnings, deductions, employer costs and leave liability movements. Posted account totals are visible to Finance members.</small></HRForm> :
        <p>Add Payroll in this department to prepare a Finance handoff.</p>)}
  </details>)}</>;
}

function Letters({ person }: { person: Person }) {
  return <>{person.letters.map(letter => <details className="panel hr-panel" key={letter.id}>
    <summary>{letter.title} · {letter.created.slice(0,10)}</summary>
    <small>Issued by {letter.author}</small>
    <p style={{ whiteSpace:"pre-wrap" }}>{letter.body}</p>
  </details>)}</>;
}

function Employee({ data }: { data: HRData }) {
  const [kind, setKind] = useState<Kind>("Annual");
  const [start, setStart] = useState(data.today);
  const [end, setEnd] = useState(data.today);
  const me = data.me;
  if (!me.latest) return <div className="panel empty"><h2>Employment record needed</h2><p>Ask HR to add your work schedule and region.</p></div>;
  const term = me.current ?? me.latest;
  return <>
    <div className="hr-row"><div><h2>{term.role}</h2><p className="muted">{term.type} · {term.region} · {weekHours(term.schedule)} h/week · {data.manager ?? "No department manager"}</p></div>
      {data.manager && <WorkspaceDialog primaryTrigger title="New request" subtitle={"Reviewed by " + data.manager}>
        <HRForm data={data} label="Submit request" build={(v,requestKey)=>({operation:"submit",requestKey,kind,start,end:isWork(kind) ? start : end,hours:Number(v.hours || 0)})}>
          <label>Leave or attendance<select value={kind} onChange={e=>setKind(e.target.value as Kind)}>
            {categories.map(c=><option key={c}>{c}</option>)}</select></label>
          <div className="hr-grid"><label>Start date<input type="date" value={start} required max={isWork(kind) ? data.today : undefined}
            onChange={e=>{ setStart(e.target.value); if (e.target.value > end || end === start) setEnd(e.target.value); }} /></label>
            {!isWork(kind) && <label>End date<input type="date" value={end} min={start} required onChange={e=>setEnd(e.target.value)} /></label>}</div>
          {isWork(kind) && <label>Hours worked<input type="number" name="hours" step=".01" min=".01" max="24" required /></label>}
          <p className="muted">{isWork(kind) ? "Report one day at a time." : "Full scheduled days. Annual and personal leave exclude recorded public holidays."}</p>
        </HRForm></WorkspaceDialog>}
    </div>
    {!data.manager && <p className="notice">Ask HR to check your manager and their department membership before submitting.</p>}
    <Summary person={me} />
    <details className="panel hr-panel"><summary>My employment and calendar</summary>
      <p>Manager · {data.manager ?? "Unassigned"}</p>
      {me.terms.map(t => <p key={t.id}>From {t.effective} · {t.role} · {t.type} · {t.region} · {t.rate}/h · {week.map((day,i)=>day+" "+t.schedule[i]+"h").join(" · ")}</p>)}
      {data.calendar.map(p => <details key={p.id}><summary>{p.region} · Calendar from {p.effective}</summary>
        {p.holidays.map(h => <p key={h.day}>{h.day} · {h.name}</p>)}</details>)}
      {me.adjustments.map(a => <p key={a.id}>{a.effective} · {a.kind} adjustment {a.hours} h · {a.reason}</p>)}
    </details>
    <Letters person={me} />
    <Statements person={me} data={data} />
    <h2>My requests & time</h2>
    {me.entries.map(e => <EntryCard key={e.id} data={data} entry={e} />)}
    {!me.entries.length && <p>No requests or hours recorded.</p>}
  </>;
}

function Team({ data }: { data: HRData }) {
  const entries = data.team.flatMap(p=>p.entries.map(e=>({e,name:p.name}))).sort((a,b)=>b.e.id-a.e.id);
  const pending = entries.filter(({e}) => e.state === "pending");
  return <>
    <h2>Attendance · {data.team.length} direct reports</h2>
    <div className="hr-grid">
      {(["worked","away","pending","unreported"] as const).map(k => <div className="panel hr-panel" key={k}>
        <small>{{worked:"Approved work",away:"Approved absence",pending:"Pending hours",unreported:"Past hours unreported"}[k]}</small>
        <strong className="hr-value">{round(data.team.reduce((sum,p) => sum + p.summary[k],0))} h</strong>
      </div>)}
    </div>
    <div className="hr-table" tabIndex={0} role="region" aria-label="Team attendance">
      <table><thead><tr><th>Team member</th>{Array.from({length:7},(_,i)=><th key={i}>{nextDay(data.day,i).slice(5)}</th>)}</tr></thead>
        <tbody>{data.team.map(p => <tr key={p.id}><th>{p.name}</th>{p.week.map((s,i) => <td key={i} data-state={s.split(" ")[0]}>{s}</td>)}</tr>)}</tbody></table>
    </div>
    <small>Rostered hours show the planned schedule. Pending entries still need a decision.</small>
    <h2>Awaiting review · {pending.length}</h2>
    {pending.map(({e,name})=><EntryCard key={e.id} entry={e} name={name} data={data} />)}
    <details><summary>Team history</summary>
      {entries.filter(({e})=>e.state !== "pending").map(({e,name})=><EntryCard key={e.id} entry={e} name={name} data={data} />)}
    </details>
  </>;
}

function ServiceCredit({ data,person }: { data:HRData;person:Person }) {
  const credit = person.credit;
  if (!credit) return null;
  if (credit.blocker!==null) return <p className="notice">Annual leave by service · {credit.blocker}</p>;
  return <section className="panel hr-panel" aria-label="Service credit">
    <h3>Annual leave by service · {credit.due} h to credit</h3>
    <p>{credit.region} · Rules v{credit.policyId} · Service from {credit.hire} · Period from {credit.cycle}</p>
    <div className="hr-table" tabIndex={0}><table aria-label="Annual leave calculation">
      <thead><tr><th>Days due</th><th>Hours per day</th><th>Already credited</th><th>Credit date</th></tr></thead>
      <tbody><tr><th scope="row">{credit.days}</th><td>{credit.daily}</td><td>{credit.credited} h</td><td>{credit.effective}</td></tr></tbody>
    </table></div>
    {credit.completed!==null && <p>{credit.annualDays} days × {credit.completed} completed months / 12, rounded to {credit.days} days.</p>}
    {credit.asOf>data.today ? <p>Choose a balance date through today to record the credit.</p> :
      <HRForm key={credit.fingerprint} data={data} label="Credit annual leave" build={(v,requestKey)=>({
        operation:"grant",userId:person.id,asOf:credit.asOf,fingerprint:credit.fingerprint,requestKey,verified:v.verified==="on",
      })}>
        <label><input type="checkbox" name="verified" required />
          I verified the service start, eligibility{credit.attendance!==null ? `, at least ${credit.attendance}% attendance` : ", completed months and unpaid leave"} and that opening balances and prior credits exclude these hours.</label>
      </HRForm>}
  </section>;
}

function Employment({ data, person, admin }: { data: HRData; person: Person; admin: Admin }) {
  const prior = person.latest;
  const member = admin.people.find(p=>p.id===person.id)!;
  const regions = [...new Set(admin.policies.filter(p=>p.state==="approved").map(p=>p.region))];
  const first = person.terms.at(-1);
  const currentRegion = (person.current ?? prior)?.region;
  const currentPlan = admin.policies.find(p=>p.region===currentRegion && p.state==="approved" && p.effective<=data.day)?.rules.service;
  if (!regions.length) return <p className="notice">Open Rules and approve a region before adding employment records.</p>;
  return <>
    <div className="hr-row"><div><h2>{member.name}</h2><p>Reports to {member.manager ?? "no assigned manager"}</p></div>
      <div className="button-group">
        <WorkspaceDialog title={prior ? "Change terms" : "Add employment"} primaryTrigger subtitle={member.name}>
          <HRForm key={prior?.id} data={data} label="Save employment" build={v=>({operation:"terms",userId:person.id,region:v.region,
            effective:v.effective,base:prior?.id ?? null, terms:{role:v.role,type:v.type,rate:Number(v.rate),annual:Number(v.annual||0),
              personal:Number(v.personal||0),schedule:week.map(k=>Number(v[k]))}})}>
            <label>Position<input name="role" required maxLength={100} defaultValue={prior?.role ?? member.role} /></label>
            <div className="hr-grid">
              <label>Region<select required name="region" defaultValue={prior?.region}>{regions.map(r=><option key={r}>{r}</option>)}</select></label>
              <label>Employment type<select name="type" defaultValue={prior?.type}>{employmentTypes.map(t=><option key={t}>{t}</option>)}</select></label>
              <label>Effective from<input type="date" name="effective" required min={prior && nextDay(prior.effective)} defaultValue={data.today} /></label>
              <label>Base hourly rate<input name="rate" required type="number" min=".01" step=".01" defaultValue={prior?.rate} /></label>
            </div>
            <strong>Ordinary hours by weekday</strong>
            <div className="hr-days">{week.map((day,i)=><label key={day}>{day}<input type="number" name={day} required min="0" max="24" step=".01"
              defaultValue={prior?.schedule[i] ?? (i < 5 ? 7.6 : 0)} /></label>)}</div>
            {!prior && <div className="hr-grid">{leaveTypes.map(k=><label key={k}>Opening {k.toLowerCase()} hours
              <input name={k.toLowerCase()} type="number" min="0" step=".01" defaultValue={0} required /></label>)}</div>}
            <small>Accrual begins on the effective date. Opening hours should exclude accrual from that date.</small>
          </HRForm>
        </WorkspaceDialog>
        {prior && <WorkspaceDialog title="Issue letter" subtitle={member.name}>
          <HRForm key={person.letters.length} data={data} label="Issue letter to employee"
            build={(v,requestKey)=>({ operation:"letter", userId:person.id, title:v.title, body:v.body, requestKey })}>
            <label>Letter title<input name="title" required maxLength={150} /></label>
            <label>Letter text<textarea name="body" rows={8} required minLength={3} maxLength={10000} /></label>
            <small>The employee and HR administrators can read this permanent record.</small>
          </HRForm></WorkspaceDialog>}
        {prior && <WorkspaceDialog title="Adjust leave" subtitle={member.name}>
          <LeaveReference region={currentRegion} plan={currentPlan} />
          <HRForm data={data} label="Record adjustment" build={(v,requestKey)=>({operation:"adjust",requestKey,userId:person.id,
            effective:v.effective,kind:v.kind,reason:v.reason,hours:Number(v.hours)})}>
            <label>Leave type<select name="kind">{leaveTypes.map(k=><option key={k}>{k}</option>)}</select></label>
            <label>As of<input name="effective" type="date" required defaultValue={data.today} max={data.today} /></label>
            <label>Hours to add or subtract<input name="hours" required type="number" step=".01" /></label>
            <label>Reason visible to employee<input required minLength={3} maxLength={500} name="reason" /></label>
          </HRForm></WorkspaceDialog>}
      </div>
    </div>
    <Summary person={person} />
    <ServiceCredit data={data} person={person} />
    <Letters person={person} />
    {first && <p>Opening balances · {first.annual} h annual · {first.personal} h personal</p>}
    {person.terms.map(t => <div className="panel hr-panel" key={t.id}><h3>{t.role} · {t.region} · {t.effective}</h3>
      <p>{t.type} · {t.rate}/h · {weekHours(t.schedule)} h/week</p>
      <small>{week.map((day,i)=>day+" "+t.schedule[i]+"h").join(" · ")} · Recorded by {t.author}</small></div>)}
    {person.adjustments.map(a=><p key={a.id}>{a.effective} · {a.kind} {a.hours} h · {a.reason} · {a.author}</p>)}
  </>;
}

function Liability({ admin }: { admin: Admin }) {
  const totals = new Map<string,number>();
  const [manager,setManager] = useState("");
  const managers = new Map(admin.people.flatMap(p => p.managerId ? [[p.managerId,p.manager] as const] : []));
  const rows = admin.balances.flatMap(p => {
    if (manager && p.managerId !== manager) return [];
    if (!p.balance) return [];
    const { currency,liability } = p.balance;
    totals.set(currency,(totals.get(currency) ?? 0)+liability);
    return [{ ...p.balance, name:p.name,id:p.id }];
  });
  return <>
    <div className="hr-row"><h2>Annual leave liability</h2>
      <label>Reporting manager<select value={manager} onChange={e => setManager(e.target.value)}>
        <option value="">All employees</option>
        {Array.from(managers,([id,name])=><option key={id} value={id}>{name}</option>)}
      </select></label>
    </div>
    <p>Estimated from accrued annual hours at the effective base rate plus configured annual loading. Pending and future bookings are excluded.</p>
    {Array.from(totals,([currency,cents])=><strong key={currency} className="hr-value">{amount(cents,currency)}</strong>)}
    <div className="hr-table" tabIndex={0} role="region" aria-label="Leave balances">
      <table><thead><tr><th>Employee</th><th>Annual hours</th><th>Personal hours</th><th>Liability</th></tr></thead>
        <tbody>{rows.map(r=><tr key={r.id}><th>{r.name}</th><td>{r.annual}</td><td>{r.personal}</td><td>{amount(r.liability,r.currency)}</td></tr>)}</tbody></table>
    </div>
    {!rows.length && <p>No effective employment records for this date.</p>}
  </>;
}

type Preview = NonNullable<Awaited<ReturnType<typeof reviewPay>>["result"]>;
function PayLines({ pay }: { pay: Preview }) {
  const earnings = new Map<string, { hours: number; cents: number }>();
  let loading = 0;
  for (const line of pay.lines) {
    if (!line.hours) continue;
    const annual = line.entryId !== undefined && line.category === "Annual";
    const label = line.worked ? "Work" : !line.entryId ? "Public holidays" : annual ? "Annual leave" : "Personal leave";
    const row = earnings.get(label) ?? { hours: 0, cents: 0 };
    const base = annual && line.multiplier > 1 ? Math.min(line.cents,moneyRound(line.rate * line.hours * 100,pay.currency)) : line.cents;
    row.hours += line.hours;
    row.cents += base;
    loading += line.cents - base;
    earnings.set(label,row);
  }
  return <>
    <div className="hr-grid">{(["gross","deductions","net","employer"] as const).map(k=><div key={k}>
      <small>{k === "employer" ? "Employer contribution" : k}</small><strong>{amount(pay[k],pay.currency)}</strong></div>)}</div>
    <section aria-label="Gross pay breakdown">
      {[...earnings].map(([label,row]) => <div className="hr-row" key={label}>
        <span>{label} · {round(row.hours)} h</span><span>{amount(row.cents,pay.currency)}</span>
      </div>)}
      {loading > 0 && <div className="hr-row"><span>Annual leave loading</span><span>{amount(loading,pay.currency)}</span></div>}
    </section>
    {pay.lines.filter(l => l.worked && l.hours !== l.scheduled).map(l =>
      <p className="hr-warning" key={l.day}>{l.day} · {l.hours} h worked against {l.scheduled} h scheduled. Check the difference before processing pay.</p>)}
    <details><summary>Daily breakdown</summary>{pay.lines.map(l=><p key={l.day}>{l.day} · {l.category} · {l.hours} h × {l.rate} × {l.multiplier} · {amount(l.cents,pay.currency)} · Rules v{l.policyId}</p>)}</details>
  </>;
}

function Pay({ data, person }: { data: HRData; person: Person }) {
  const [preview,setPreview] = useState<Preview>();
  const [error,setError] = useState("");
  const [pending,start] = useTransition();
  if (!person.latest) return <p>Add employment terms first.</p>;
  const currency = data.admin?.policies.find(p=>p.state === "approved" && p.region === person.latest.region)?.rules.currency;
  return <>
    <h2>Review pay</h2>
    <p>Uses approved time, paid leave and scheduled public holidays. Enter verified deductions from your payroll system. Check contributions and any award or overtime differences before issuing.</p>
    <form className="resource-form" onChange={()=>setPreview(undefined)} onSubmit={e=>{
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.currentTarget));
      start(async()=>{
        setError(""); setPreview(undefined);
        const result = await reviewPay(data.domainId,{ userId:person.id, start:v.start, end:v.end, deductions:Number(v.deductions) })
          .catch(() => ({ result:undefined, error:"Connection interrupted. Review the dates and retry." }));
        if (result.result) setPreview(result.result); else setError(result.error ?? "Unable to calculate.");
      });
    }}>
      <fieldset disabled={pending}><div className="hr-grid">
        <label>Period start<input type="date" name="start" required defaultValue={data.today} /></label>
        <label>Period end<input type="date" name="end" required defaultValue={data.today} /></label>
        <label>External deductions {currency}<input type="number" name="deductions" min="0" step={currency && !currencyDigits(currency) ? 1 : 0.01} required defaultValue={0} /></label>
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <button className="button button-secondary">Calculate preview</button></fieldset>
    </form>
    {preview && <div className="panel hr-panel">
      <PayLines pay={preview} />
      <HRForm data={data} label="Issue statement" onSaved={()=>setPreview(undefined)} build={v => ({
        operation:"issue",userId:person.id,start:preview.start,end:preview.end,deductions:preview.deductions/100,
        payDate:v.payDate,fingerprint:preview.fingerprint })}>
        <label>Pay date<input name="payDate" type="date" required min={preview.end} defaultValue={preview.end} /></label>
        <label><input type="checkbox" required /> I verified the amounts. Issue to the employee and lock this period.</label>
      </HRForm>
    </div>}
    <Statements person={person} data={data} hr />
  </>;
}

export function HRIS({ data, href, tab, aiAvailable }: { data: HRData; href: string; tab: string; aiAvailable: boolean }) {
  const { admin } = data;
  const router = useRouter();
  const [switching,navigate] = useTransition();
  const person = admin?.person;
  const tabs = { self:"My leave & time", ...(data.team.length && {team:"My team"}),
    ...(admin && {people:"Employment", liability:"Liability",pay:"Payroll", rules:"Rules"}) };
  const current = Object.hasOwn(tabs,tab) ? tab : admin ? admin.policies.some(p=>p.state==="approved") ? "people" : "rules" : data.team.length ? "team" : "self";
  return <div className="hr-workspace">
    <nav className="workspace-views" aria-label="HRIS views">{Object.entries(tabs).map(([k,v])=>
      <Link key={k} aria-current={current===k ? "page" : undefined} href={href+"&tab="+k+"&day="+data.day+(person ? "&employee="+person.id : "")}>{v}</Link>)}</nav>
    <div className="hr-row">
      {admin && person && ["people","pay"].includes(current) && <label>Employee<select value={person.id} disabled={switching} onChange={e=>{
        const url = href+"&tab="+current+"&day="+data.day+"&employee="+e.target.value;
        navigate(()=>router.replace(url,{scroll:false}));
      }}>
        {admin.people.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select></label>}
      {current !== "rules" && current !== "pay" && <form className="hr-date" action={href.split("?")[0]}>
        {[...new URLSearchParams(href.split("?")[1])].map(([k,v])=><input key={k} type="hidden" name={k} value={v} />)}
        <input type="hidden" name="tab" value={current} />
        {person && <input type="hidden" name="employee" value={person.id} />}
        <label>{current === "team" ? "Week starting" : "Balances at"}<input name="day" type="date" required defaultValue={data.day} /></label>
        <button className="button button-secondary">Show</button>
      </form>}
    </div>
    {current==="self" && <Employee data={data} />}
    {current==="team" && <Team data={data} />}
    {switching && <p role="status">Loading employment record…</p>}
    {!switching && current==="people" && admin && person && <Employment key={person.id} person={person} admin={admin} data={data} />}
    {current==="liability" && admin && <Liability admin={admin} />}
    {!switching && current==="pay" && person && <Pay key={person.id} person={person} data={data} />}
    {current==="rules" && admin && <HRRules data={data} admin={admin} ai={aiAvailable} />}
  </div>;
}
