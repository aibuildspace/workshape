"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import type { hrWorkspace } from "@/lib/hris";
import { saveHR } from "../../app/team/[id]/hr-actions";

export type HRData = ReturnType<typeof hrWorkspace>;
export type Admin = NonNullable<HRData["admin"]>;
export type Person = HRData["me"];
export type FormValues = Record<string,string>;
export function HRForm({ data, label, build, children, onSaved, secondary, disabled, blocker }: { data: HRData; label: string;
  build: (values: FormValues, key: string) => unknown; children?: ReactNode; onSaved?: () => void; secondary?: boolean; disabled?: boolean; blocker?: string }) {
  const [pending,start] = useTransition();
  const [error,setError] = useState("");
  const [message,setMessage] = useState("");
  const key = useRef("");
  return <form className="resource-form" onChange={() => { setMessage(""); key.current = ""; }}
    onSubmit={event => {
      event.preventDefault();
      if (blocker) return;
      const form = event.currentTarget;
      const fields = Object.fromEntries(new FormData(form)) as FormValues;
      setError(""); setMessage("");
      key.current ||= crypto.randomUUID();
      start(async () => {
        try {
          const result = await saveHR(data.domainId,build(fields,key.current));
          if (result.error) { setError(result.error); return; }
          key.current = "";
          form.closest("dialog")?.close();
          setMessage("Saved.");
          onSaved?.();
        } catch { setError("Unable to save. Check your connection and try again."); }
      });
    }}>
    <fieldset disabled={pending || disabled}>{children}
      {error && <p role="alert" className="form-error">{error}</p>}
      {blocker && <small>{blocker}</small>}
      <button disabled={!!blocker} className={`button button-${secondary ? "secondary" : "primary"}`} type="submit">{pending ? "Saving…" : label}</button>
      {message && <small role="status">{message}</small>}
    </fieldset>
  </form>;
}
