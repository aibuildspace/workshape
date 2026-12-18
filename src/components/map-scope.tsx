import { ChevronDown, List } from "lucide-react";
import type { MapDirectory } from "./map-workspace";

export function MapScope({ departments, value, onChange, disabled = false, compact = false }: {
  departments: MapDirectory["departments"]; value: string; onChange: (value: string) => void; disabled?: boolean; compact?: boolean;
}) {
  return <label className={compact ? "map-scope is-compact" : "map-scope"}>
    {compact ? <span className="map-scope-orbit" /> : <List />}
    <span>{departments.find((dept) => dept.id === value)?.name ?? (compact ? "all maps" : "All maps")}</span>
    <ChevronDown />
    <select aria-label={compact ? "Process scope" : "Filter maps by department"} value={value} disabled={disabled}
      onChange={(event) => onChange(event.target.value)}>
      <option value="">All maps</option>
      {departments.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>;
}
