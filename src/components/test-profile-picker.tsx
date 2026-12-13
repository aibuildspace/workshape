"use client";

import { useActionState, useState } from "react";
import type { ActionState } from "../../app/actions";

export function TestProfilePicker({ action, profiles, selected = "", label = "Test profile", submitLabel = "Switch profile" }: {
  action: (state: ActionState, data: FormData) => Promise<ActionState>;
  profiles: readonly { key: string; label: string }[];
  selected?: string; label?: string; submitLabel?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [profile, setProfile] = useState(selected);
  return <form action={formAction} className="test-profile-picker">
    <label>{label}<select name="profile" required value={profile} disabled={pending}
      onChange={(event) => setProfile(event.target.value)}>
      <option value="" disabled>Choose a profile…</option>
      {profiles.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
    </select></label>
    <p className="test-profile-help">Fictional accounts · local development only</p>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    <button type="submit" className="button button-secondary" disabled={pending || !profile || profile === selected}>
      {pending ? "Switching…" : submitLabel}
    </button>
  </form>;
}
