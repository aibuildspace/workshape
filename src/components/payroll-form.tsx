"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";

export function PayrollForm({ action, children }: {
  action: (data: FormData) => Promise<{ href: string } | { error: string }>; children: ReactNode;
}) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const data = new FormData(event.currentTarget, submitter);
    setError("");
    start(async () => {
      try {
        const result = await action(data);
        if ("error" in result) { setError(result.error); return; }
        const next = new URL(result.href, window.location.origin);
        if (next.pathname === window.location.pathname && next.search === window.location.search) router.refresh();
        else router.push(result.href);
      } catch {
        setError("The payroll update could not be saved. Try again.");
      }
    });
  }
  return <form onSubmit={submit}>
    <fieldset disabled={pending} className="stack payroll-fields">{children}</fieldset>
    {pending && <p className="field-hint" role="status">Saving…</p>}
    {error && <p className="notice error" ref={errorRef} tabIndex={-1} role="alert">{error}</p>}
  </form>;
}

export function PayrollConnectionFields({ options, initialFinance, initialReviewer }: {
  options: { id: string; name: string; reviewers: { id: string; name: string }[] }[];
  initialFinance?: string; initialReviewer?: string;
}) {
  const id = useId();
  const [finance, setFinance] = useState(initialFinance ?? "");
  const reviewers = options.find(({ id }) => id === finance)?.reviewers ?? [];
  const [reviewer, setReviewer] = useState(initialReviewer ?? "");
  return <>
    <label><span id={`${id}-finance`}>Finance department</span><select aria-labelledby={`${id}-finance`} name="financeId" value={finance} required onChange={(event) => {
      setFinance(event.target.value); setReviewer("");
    }}>
      <option value="">Choose Finance</option>
      {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>
    <label><span id={`${id}-reviewer`}>Finance reviewer</span><select aria-labelledby={`${id}-reviewer`} name="reviewerId" value={reviewer}
      required onChange={(event) => setReviewer(event.target.value)}>
      <option value="">Choose a Finance administrator</option>
      {reviewers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select></label>
  </>;
}
