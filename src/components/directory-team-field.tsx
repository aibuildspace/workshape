"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { teamKey } from "@/lib/directory-team";

export function DirectoryTeamField({ teams, value, onChange, canCreate }: {
  teams: string[]; value: string; onChange: (value: string) => void; canCreate: boolean;
}) {
  const [previous, setPrevious] = useState<string | null>(null);
  const match = teams.find(team => teamKey(team) === teamKey(value));
  const creating = canCreate && previous !== null;

  return <div className="directory-team-field">
    {creating ? <label>New team name
      <input autoFocus required maxLength={100} pattern=".*\S.*" title="Enter a team name"
        placeholder="e.g. People operations" value={value} onChange={event => onChange(event.target.value)} />
    </label> : <label>Team
      <select value={match ?? value} onChange={event => onChange(event.target.value)}>
        <option value="">No team</option>
        {value && !match && <option value={value}>{value}</option>}
        {teams.map(team => <option key={team} value={team}>{team}</option>)}
      </select>
    </label>}
    {canCreate && <button type="button" onClick={() => {
      if (previous === null) { setPrevious(value); onChange(""); }
      else { onChange(previous); setPrevious(null); }
    }}>{creating ? "Cancel" : <><Plus size={14} aria-hidden="true"/>New team</>}</button>}
    {creating && <small role="status">{match ? `Saving will use the existing team “${match}”.` :
      "Saving this person creates the team and assigns them to it."}</small>}
  </div>;
}
