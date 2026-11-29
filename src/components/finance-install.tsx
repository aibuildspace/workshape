"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { installFinanceTools } from "../../app/finance/actions";

export function FinanceInstall({ domainId }: { domainId: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  return <details className="finance-install">
    <summary>Finance tools</summary>
    <p className="muted">Add Budget vs actuals, Budget planner, Reforecast, Spend requests, and Month-end review with their shared Finance objects. Department members will see the records; admins will manage imports and approvals.</p>
    <button className="button button-primary" type="button" disabled={pending} onClick={() => startTransition(async () => {
      setError("");
      const result = await installFinanceTools(domainId);
      if (result.error) setError(result.error);
      else router.refresh();
    })}>{pending ? "Adding…" : "Add Finance tools"}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </details>;
}
