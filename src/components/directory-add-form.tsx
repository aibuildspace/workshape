"use client";

import { useState, useTransition } from "react";
import { DirectoryTeamField } from "./directory-team-field";
import { addDirectoryPerson } from "../../app/actions";

export function DirectoryAddForm({ managers, teams, canCreateTeam, onCreated }: { onCreated: (id: string) => void; teams: string[]; canCreateTeam: boolean; managers: { id: string; name: string }[] }) {
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [managerId, setManagerId] = useState("");
  const [isManager, setIsManager] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await addDirectoryPerson({ name, jobTitle, department, managerId: managerId || null, isManager });
      if (result.error) { setError(result.error); return; }
      onCreated(result.created!.id);
    });
  }

  return <form className="employee-edit-form" onSubmit={submit}>
    <label>Name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label>Job title<input maxLength={100} value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} /></label>
    <DirectoryTeamField teams={teams} value={department} onChange={setDepartment} canCreate={canCreateTeam} />
    <label>Reports to<select value={managerId} onChange={(event) => setManagerId(event.target.value)}>
      <option value="">No reporting manager</option>
      {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.name}</option>)}
    </select></label>
    <label className="employee-manager-check"><input type="checkbox" checked={isManager}
      onChange={(event) => setIsManager(event.target.checked)} /> Can manage directory people</label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button button-primary" disabled={pending} type="submit">{pending ? "Adding…" : "Add directory person"}</button>
  </form>;
}
