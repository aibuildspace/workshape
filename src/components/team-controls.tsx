"use client";

import { useState, useTransition, type ReactNode } from "react";

export function TeamFilters({ labels, selected, onSelect }: { labels: Record<string, string>; selected: string; onSelect: (view: string) => void }) {
  return <div className="workspace-views team-action-views" role="group" aria-label="Filter records">
    {Object.entries(labels).map(([value, label]) => <button key={value} type="button" aria-pressed={selected === value}
      onClick={() => onSelect(value)}>{label}</button>)}
  </div>;
}

type ChangeProps = {
  label: string; submitLabel?: string; children: ReactNode; create?: boolean;
  fields: { operation: string; id?: string; expectedRevision?: number };
  save: (input: unknown) => Promise<{ error: string | null }>;
  onSaved: (values: Record<string, FormDataEntryValue>) => void;
};

export function TeamChange({ label, submitLabel, create, children, fields, save, onSaved }: ChangeProps) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const input: Record<string, unknown> = { ...values, ...fields };
    for (const field of form.querySelectorAll<HTMLInputElement>('input[type="number"]'))
      input[field.name] = field.valueAsNumber;
    setError("");
    start(async () => {
      const result = await save(input);
      if (result.error) { setError(result.error); return; }
      form.reset();
      form.closest("details")?.removeAttribute("open");
      onSaved(values);
    });
  }
  return <details className={create ? "panel team-create" : "team-history"}>
    <summary>{label}</summary>
    <form onSubmit={submit} className="agent-form resource-form">
      <fieldset disabled={pending}>
        {children}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="button button-primary">{pending ? "Saving…" : submitLabel ?? label}</button>
      </fieldset>
    </form>
  </details>;
}
