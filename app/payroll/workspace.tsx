import Link from "next/link";
import { notFound } from "next/navigation";
import { formatDate, formatTimestamp } from "@/components/case-display";
import { PayrollConnectionFields, PayrollForm } from "@/components/payroll-form";
import { Shell } from "@/components/shell";
import { WorkCompletion } from "@/components/work-completion";
import { mayProcessPayroll, payrollSetupOptions, payrollStatuses, payrollWorkspace } from "@/lib/payroll";
import { workDate } from "@/lib/team-tools";
import { toolBack, toolContext, withToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin } from "@/lib/work-navigation";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";
import { savePayroll } from "./actions";

import { AccountMappings, JournalReview, money } from "./journals";

function BatchFields({ batch }: { batch?: { payDate: string; payees: number; netCents: number; currency: string; country: string | null } }) {
  return <div className="field-grid payroll-inputs">
    <label>Pay date<input name="payDate" type="date" required readOnly={!!batch?.country} defaultValue={batch?.payDate} /></label>
    <label>Payees<input name="payees" type="number" required min={1} max={9999999} step={1} readOnly={!!batch?.country} defaultValue={batch?.payees} /></label>
    <label>Net total ({batch?.currency ?? "AUD"})<input name="amount" type="text" inputMode="decimal" required maxLength={15}
      pattern="[0-9]{1,12}([.][0-9]{1,2})?" readOnly={!!batch?.country} defaultValue={batch ? (batch.netCents / 100).toFixed(2) : undefined} /></label>
  </div>;
}

export async function PayrollScreen({ side, id, query }: {
  side: "payroll" | "finance"; id: string; query: Record<string, string | string[] | undefined>;
}) {
  const actor = await requireActor();
  if (query.batch !== undefined && typeof query.batch !== "string") notFound();
  let view;
  try { view = payrollWorkspace(actor, side, id, query.batch); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const { domain, selected, list, connection, events, mappings, posting } = view;
  const isFinance = side === "finance";
  const navigation = toolContext(query);
  const work = workReturn(query);
  const source = toolBack(query, domain);
  const back = work ?? source;
  const base = isFinance ? `/finance/${id}/payroll` : `/payroll/${id}`;
  const links = (href: string) => withWorkOrigin(withToolContext(href, navigation), work?.origin);
  const action = (operation: Parameters<typeof savePayroll>[1]) =>
    savePayroll.bind(null, id, operation, selected?.id ?? null, navigation, work?.origin);
  const setupOptions = !isFinance && actor.role === "function_owner" && !selected ? payrollSetupOptions(actor) : [];
  const editable = !isFinance && selected && ["draft", "returned"].includes(selected.status);
  const paymentAction = isFinance && selected && (selected.status === "submitted" || selected.status === "approved");
  const backToWork = work ? { href: work.href, label: `Back to ${work.label === "Work queue" ? "work queue" : work.label}` } : undefined;

  return <Shell actor={actor} section={work ? work.origin.from === "home" ? "home" : "work" : source.section}>
    <div className="payroll-workspace stack">
      <header className="workspace-heading catalog-heading">
        <div><Link className="text-link back-link" href={back.href}>← {back.label}</Link>
          <h1>{selected?.sourceRef ?? (isFinance ? "Payroll payments" : "Payroll")}</h1>
          <p className="muted">{domain.name}{selected ? isFinance ? ` · Payroll payments` : ` · Payroll` : ""}</p></div>
        {selected ? <Link className="button button-secondary" href={links(base)}>All batches</Link> :
          isFinance && <Link className="button button-secondary" href={links(`/finance/${id}`)}>Finance workspace</Link>}
      </header>

      {!selected && !isFinance && <>
        <section className="panel content-panel">
          <h2>Finance connection</h2>
          {connection ? <p>{connection.financeName} · {connection.reviewerName}</p> :
            <p className="muted">A function owner connects this department to Finance before batches can be sent.</p>}
          {actor.role === "function_owner" && (setupOptions.length > 0 ?
            <details className="payroll-options" open={!connection}>
              <summary>{connection ? "Change connection" : "Connect to Finance"}</summary>
              <PayrollForm key={connection?.revision ?? 0} action={action("connect")}>
                <input name="revision" type="hidden" value={connection?.revision ?? 0} />
                <PayrollConnectionFields options={setupOptions} initialFinance={connection?.financeId} initialReviewer={connection?.reviewerId} />
                <p className="field-hint">Batches already sent keep their Finance destination.</p>
                <div><button className="button button-primary">Save connection</button></div>
              </PayrollForm>
            </details> : <p className="field-hint">Add Finance tools to a department before connecting Payroll.</p>)}
        </section>
        <details className="panel content-panel payroll-options">
          <summary>New payroll batch</summary>
          <p className="field-hint">Use the reference and net total from your payroll system. Use one batch per run.</p>
          <PayrollForm action={action("create")}>
            <label>Payroll run reference<input name="sourceRef" required minLength={2} maxLength={80} /></label>
            <BatchFields />
            <div><button className="button button-primary">Create draft</button></div>
          </PayrollForm>
        </details>
      </>}

      {isFinance && (!selected || (posting && selected.status === "submitted")) &&
        <AccountMappings mappings={mappings} country={selected?.country ?? undefined} action={action("mapping")} />}

      {!selected && <section className="panel content-panel">
        <h2>{isFinance ? "Batches for Finance" : "Payroll batches"}</h2>
        {list.length ? <ul className="payroll-list">{list.map((batch) => <li key={batch.id}>
          <Link href={links(`${base}?${new URLSearchParams({ batch: batch.id })}`)}>
            <span><strong>{batch.sourceRef}</strong><small>{formatDate(batch.payDate)} · {batch.payees} payees{isFinance ? ` · ${batch.payrollName}` : ""}</small></span>
            <span><strong>{money(batch.netCents, batch.currency)}</strong><small>{payrollStatuses[batch.status]}</small></span>
          </Link>
        </li>)}</ul> : <p className="muted">{isFinance ? "Payroll batches appear here when Payroll sends them for review." : "No payroll batches yet."}</p>}
      </section>}

      {selected && <>
        {selected.status === "paid" && selected.paidDate && <WorkCompletion title="Payment recorded" back={backToWork}
          detail={`${money(selected.netCents, selected.currency)} · ${formatDate(selected.paidDate)} · ${selected.paymentRef}`} />}
        <section className="panel content-panel">
          <h2>{selected.status === "paid" ? "Batch details" : payrollStatuses[selected.status]}</h2>
          <dl className="payroll-facts">
            <div><dt>Pay date</dt><dd>{formatDate(selected.payDate)}</dd></div>
            <div><dt>Payees</dt><dd>{selected.payees}</dd></div>
            <div><dt>Net total</dt><dd>{money(selected.netCents, selected.currency)}</dd></div>
            {selected.financeName && <div><dt>Finance department</dt><dd>{selected.financeName}</dd></div>}
            {isFinance && <div><dt>Payroll department</dt><dd>{selected.payrollName}</dd></div>}
          </dl>
          {!selected.country && <p className="field-hint">Net-only batch · payment tracking only. No automatic GL posting.</p>}
          {selected.status === "reversed" && selected.paymentRef && <p>Original payment reference · {selected.paymentRef}</p>}
          {posting && <JournalReview batch={selected} review={posting} mappings={mappings}
            action={action("payment")} canAct={mayProcessPayroll(actor, selected)} />}
          {selected.status === "returned" && events[0]?.note && <p className="notice">{events[0].note}</p>}
          {editable && <PayrollForm key={selected.revision} action={action("batch")}>
            <input name="revision" type="hidden" value={selected.revision} />
            <BatchFields batch={selected} />
            {!connection && !selected.financeId && <p className="field-hint">Connect Payroll to Finance to send this batch.</p>}
            <div className="button-group">
              {!selected.country && selected.status === "draft" && <button name="intent" value="save" className="button button-secondary">Save draft</button>}
              <button name="intent" value="send" className="button button-primary" disabled={!connection && !selected.financeId}>Send to Finance</button>
            </div>
          </PayrollForm>}
          {paymentAction && !mayProcessPayroll(actor, selected) && <p className="notice">Only the assigned independent reviewer can act on this batch.</p>}
          {paymentAction && (!posting || posting.reconciled) && mayProcessPayroll(actor, selected) && (selected.status === "submitted" ? <>
            <p className="muted">Compare the reference, pay date, and net total with the approved payroll run.</p>
            {(!posting || (posting.plan && !posting.outdated)) && <PayrollForm key={`approve-${selected.revision}`} action={action("payment")}>
              <input name="revision" type="hidden" value={selected.revision} />
              <div><button name="intent" value="approve" className="button button-primary">{posting ? "Approve and post payroll" : "Approve for payment"}</button></div>
            </PayrollForm>}
            <details className="payroll-options">
              <summary>Return to Payroll</summary>
              <PayrollForm key={`return-${selected.revision}`} action={action("payment")}>
                <input name="revision" type="hidden" value={selected.revision} />
                <label>What needs correcting?<textarea name="reason" required minLength={4} maxLength={500} rows={2} /></label>
                <div><button name="intent" value="return" className="button button-secondary">Return batch</button></div>
              </PayrollForm>
            </details>
          </> : <PayrollForm key={`record-${selected.revision}`} action={action("payment")}>
            <input name="revision" type="hidden" value={selected.revision} />
            <p className="muted">After paying in your bank or payment system, enter the details from the completed payment.</p>
            <label>Payment reference<input name="paymentRef" required minLength={2} maxLength={80} /></label>
            <div className="field-grid payroll-inputs">
              <label>Actual payment date<input name="paidDate" type="date" required max={workDate()} /></label>
              <label>Amount paid ({selected.currency})<input name="amount" required inputMode="decimal" maxLength={15} pattern="[0-9]{1,12}([.][0-9]{1,2})?" /></label>
              {posting?.plan && posting.plan.currency !== selected.currency &&
                <label>Actual bank debit ({posting.plan.currency})<input name="bankAmount" required inputMode="decimal" maxLength={15} /></label>}
            </div>
            <div><button name="intent" value="record" className="button button-primary">Record payment</button></div>
          </PayrollForm>)}
        </section>
        <section className="panel content-panel">
          <h2>Batch history</h2>
          <ol className="timeline">{events.map((event) => <li key={event.id}>
            <strong>{event.action}</strong><span>{event.actorName} · {formatTimestamp(event.at)}</span>
            <span>{money(event.netCents, selected.currency)} · {event.payees} payees · pay date {formatDate(event.payDate)}</span>
            {event.note && !(selected.status === "returned" && event.id === events[0]?.id) && <p>{event.note}</p>}
          </li>)}</ol>
        </section>
      </>}
    </div>
  </Shell>;
}
