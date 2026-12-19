import Link from "next/link";
import { PayrollForm } from "@/components/payroll-form";
import { countries } from "@/lib/hris-fields";
import type { payrollWorkspace } from "@/lib/payroll";
import { accountLabels, components, type Mapping } from "@/lib/payroll-posting";
import { workDate } from "@/lib/team-tools";

type Workspace = ReturnType<typeof payrollWorkspace>;
type Action = (form: FormData) => Promise<{ href: string } | { error: string }>;
export function money(cents: number, currency: string) {
  return new Intl.NumberFormat("en-AU", { style: "currency", currency }).format(cents / 100) + " " + currency;
}

export function AccountMappings({ mappings, country, action }: {
  mappings: Mapping[]; country?: string; action: Action;
}) {
  const current = mappings.filter(m => !country || country === m.country);
  const currency = mappings[0]?.currency;
  const editor = (map?: Mapping) => <PayrollForm key={map?.id ?? mappings.length} action={action}>
    <input type="hidden" name="base" value={map?.id ?? 0} />
    <div className="field-grid payroll-inputs">
      <label>Payroll country<select name="country" required defaultValue={map?.country ?? country ?? ""}>
        <option disabled value="">Choose country</option>
        {countries.filter(c => !(map || country) || c.code === (map?.country ?? country)).map(c =>
          <option value={c.code} key={c.code}>{c.name}</option>)}
      </select></label>
      <label>Reporting currency<select name="currency" required defaultValue={currency ?? ""}>
        <option disabled value="">Match the Finance ledger</option>
        {countries.filter(c => !currency || currency === c.currency).map(c =>
          <option key={c.currency}>{c.currency}</option>)}
      </select></label>
      <label>Entity<input name="entity" required maxLength={48} readOnly={!!map} defaultValue={map?.entity} /></label>
      <label>Cost centre<input name="costCenter" required maxLength={48} readOnly={!!map} defaultValue={map?.costCenter} /></label>
    </div>
    {!currency && <p className="field-hint">The first mapping sets the reporting currency for all payroll in this Finance department. Check it against existing imports and budgets.</p>}
    <table className="payroll-table" aria-label="Payroll accounts">
      <thead><tr><th>Pay component</th><th>GL account</th></tr></thead>
      <tbody>{components.map(key => <tr key={key}><th scope="row">{accountLabels[key]}</th>
        <td><input aria-label={accountLabels[key]} name={"gl-" + key} required maxLength={48} defaultValue={map?.accounts[key]} /></td>
      </tr>)}</tbody>
    </table>
    <div><button className="button button-primary">{map ? "Save new version" : "Save account mapping"}</button></div>
  </PayrollForm>;
  return <details className="payroll-options panel content-panel" open={!!country && !current.length}>
    <summary>Payroll account mappings{currency && " · " + currency}</summary>
    <p className="field-hint">Choose separate accounts for the bank, each payable and the leave provision. Approved journals keep their original accounts.</p>
    {current.map(m => <details className="payroll-options" key={m.id}>
      <summary>{m.country} · {m.entity} · {m.costCenter} · v{m.id}</summary>{editor(m)}
    </details>)}
    <details className="payroll-options" open={!current.length}><summary>Add mapping</summary>{editor()}</details>
  </details>;
}

type Review = NonNullable<Workspace["posting"]>;
function Lines({ lines, currency, label }: { lines: Review["preview"]; currency: string; label: string }) {
  const total = (key: "debit" | "credit") => money(lines.reduce((sum, l) => sum + l[key], 0), currency);
  return <div className="payroll-scroll" tabIndex={0} role="region" aria-label={label}>
    <table className="payroll-table">
      <thead><tr><th>Account</th><th>Entry</th><th>Debit</th><th>Credit</th></tr></thead>
      <tbody>{lines.map((l, i) => <tr key={i}><td>{l.account}</td><td>{l.description}</td>
        <td>{l.debit ? money(l.debit, currency) : "—"}</td><td>{l.credit ? money(l.credit, currency) : "—"}</td></tr>)}</tbody>
      <tfoot><tr><th colSpan={2}>Total</th><td>{total("debit")}</td><td>{total("credit")}</td></tr></tfoot>
    </table>
  </div>;
}

export function JournalReview({ review, batch, mappings, canAct, action }: {
  review: Review; batch: NonNullable<Workspace["selected"]>; mappings: Mapping[]; canAct: boolean; action: Action;
}) {
  const { plan, journals, reconciled, outdated } = review;
  const options = mappings.filter(m => m.country === batch.country);
  const currency = options[0]?.currency;
  const revision = <input name="revision" type="hidden" value={batch.revision} />;
  return <section className="payroll-journal stack">
    <h3>General ledger · {batch.country} · period ending {review.periodEnd}</h3>
    <dl className="payroll-facts">
      <div><dt>Gross pay</dt><dd>{money(review.gross, batch.currency)}</dd></div>
      <div><dt>Deductions</dt><dd>{money(review.deductions, batch.currency)}</dd></div>
      <div><dt>Employer contribution</dt><dd>{money(review.employer, batch.currency)}</dd></div>
      <div><dt>Leave liability change</dt><dd>{money(review.leaveMovement, batch.currency)}</dd></div>
    </dl>
    {!reconciled && <p className="notice error">Ledger entries do not reconcile. Check the posted journals before proceeding.</p>}
    {outdated && <p className="notice">Accounts changed. Prepare the journal again.</p>}
    {batch.status === "submitted" && canAct && (options.length ? <details className="payroll-options" open={!plan || outdated}>
      <summary>{plan ? "Change mapping or exchange rate" : "Prepare posting"}</summary>
      <PayrollForm key={batch.revision} action={action}>
      {revision}
      <div className="field-grid payroll-inputs">
        <label>Account mapping<select name="mapId" required defaultValue={outdated ? "" : plan?.id ?? ""}>
          <option disabled value="">Choose entity and cost centre</option>
          {options.map(m => <option value={m.id} key={m.id}>{m.entity} · {m.costCenter} · v{m.id}</option>)}
        </select></label>
        {currency === batch.currency ? <input name="rate" type="hidden" value="1" /> :
          <label>Verified rate ({currency} per {batch.currency})<input name="rate" required inputMode="decimal" defaultValue={plan?.rate} /></label>}
      </div>
      <div><button name="intent" value="prepare" className="button button-secondary">Prepare journal</button></div>
    </PayrollForm></details> : <p className="notice">Add an account mapping for {batch.country} to prepare this journal.</p>)}
    {plan && <>
      <p>Saved mapping v{plan.id} · {plan.entity} · {plan.costCenter} · {plan.rate} {plan.currency} per {batch.currency}</p>
      {!journals.length && !outdated && <>
        <Lines label="Journal preview" lines={review.preview} currency={plan.currency} />
        <p className="field-hint">Approval posts these amounts to Finance actuals. Members with ledger access can see the amounts and account descriptions.</p>
      </>}
      {journals.length > 0 && reconciled && <strong>HRIS, Payroll and posted journals reconcile</strong>}
      {journals.map(j => <details key={j.ref} className="payroll-options">
        <summary>{j.kind === "approval" ? "Payroll" : j.kind === "payment" ? "Payment" : "Reversal"} journal · {j.date}</summary>
        <p>{j.ref}</p>
        <Lines label={j.kind + " entries"} lines={j.lines} currency={plan.currency} />
        <Link className="text-link" href={`/finance/${batch.financeId}?view=actuals&period=${j.date.slice(0,7)}&postings=1&journal=${encodeURIComponent(j.ref)}#finance-ledger-postings`}>Open ledger for {j.date.slice(0,7)}</Link>
      </details>)}
      {canAct && reconciled && ["approved","paid"].includes(batch.status) && <details className="payroll-options">
        <summary>Reverse this batch</summary>
        <PayrollForm action={action}>
          {revision}
          <p>Reverses all posted entries for this batch. Verify any external payment first. This action cannot return funds.</p>
          <label>Reversal date<input type="date" name="date" required min={journals.at(-1)?.date} max={workDate()} /></label>
          <label>Reason for reversal<textarea name="reason" required minLength={4} maxLength={500} /></label>
          <div><button name="intent" value="reverse" className="button button-secondary">Reverse journals</button></div>
        </PayrollForm>
      </details>}
    </>}
  </section>;
}
