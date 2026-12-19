import { Wrench } from "lucide-react";
import { accent, paper, MinimalIcon, type IconArt } from "./minimal-icon";
import type { LibraryToolId } from "@/lib/tool-adapters";

type ToolId = LibraryToolId | "ask-a-question" | "report-builder" | "recruitment" | "payroll-payments";

// Keep the same silhouettes on cards and in the 19px collapsed sidebar.
const icons: Record<ToolId, IconArt> = {
  "ask-a-question": { tone:"teal", art:<>
    <path d="M2 6a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-8l-6 4v-4a4 4 0 0 1-2-4Z"/>
    <path d="M8.8 8a3.2 3.2 0 1 1 4.6 2.9c-1 .5-1.4.9-1.4 1.7" fill="none" stroke={paper} strokeWidth="2.1" strokeLinecap="round"/>
    <circle cx="12" cy="15.6" r="1.2" fill={paper}/>
  </> },
  "report-builder": { tone: "violet", art: <>
    <rect x="2" y="12" width="5" height="10" rx="1.5" />
    <rect x="9" y="7" width="5" height="15" rx="1.5" fill={accent} />
    <rect x="16" y="14" width="5" height="8" rx="1.5" />
    <path d="m19 1 1.6 4.1L24 7l-3.4 1.5L19 12l-1.5-3.5L14 7l3.5-1.9Z" fill={accent} />
  </> },
  hris: { tone: "violet", art: <>
    <rect x="3" y="4" width="18" height="18" rx="4" />
    <rect x="8" y="1" width="8" height="5" rx="2" fill={accent} />
    <circle cx="12" cy="11" r="3" fill={paper} />
    <path d="M6.5 19a5.5 4 0 0 1 11 0Z" fill={paper} />
  </> },
  "employee-lifecycle": { tone: "violet", art: <>
    <g fill={accent}><circle cx="16.5" cy="7.5" r="4" /><path d="M10 20v-1a6.5 6.5 0 0 1 13 0v1Z" /></g>
    <circle cx="8" cy="8" r="4.5" /><path d="M1 21v-1a7 6 0 0 1 14 0v1Z" />
  </> },
  recruitment: { tone: "rose", art: <>
    <rect x="8" y="3" width="8" height="6" rx="2" fill="none" stroke="currentColor" />
    <rect x="2" y="7" width="20" height="14" rx="3" />
    <path d="M2 10q0-4 4-4h12q4 0 4 4v2l-10 3-10-3Z" fill={accent} />
    <rect x="10" y="12" width="4" height="5" rx="1" fill={paper} />
  </> },
  "organisation-chart": { tone: "blue", art: <>
    <path d="M12 7v5M5 17v-5h14v5" fill="none" stroke="currentColor" />
    <rect x="7" y="2" width="10" height="7" rx="2" />
    <g fill={accent}><rect x="1" y="15" width="8" height="7" rx="2" /><rect x="15" y="15" width="8" height="7" rx="2" /></g>
  </> },
  "payroll-handoff": { tone: "green", art: <>
    <path d="M2 10V8q0-2 2-2l13-4q2-.6 2 2v6Z" fill={accent} />
    <rect x="2" y="7" width="20" height="14" rx="3" />
    <rect x="14" y="11" width="9" height="6" rx="2" fill={paper} /><circle cx="17" cy="14" r="1.3" />
  </> },
  "payroll-payments": { tone: "teal", art: <>
    <path d="M2 7 12 1l10 6v2H2Z" fill={accent} />
    <path d="M4 11h3v7H4zm6.5 0h3v7h-3zm6.5 0h3v7h-3zM2 20h20v2H2z" />
  </> },
  "project-management": { tone: "violet", art: <>
    <rect x="2" y="3" width="5.5" height="14" rx="2" />
    <rect x="9.25" y="3" width="5.5" height="19" rx="2" fill={accent} />
    <rect x="16.5" y="3" width="5.5" height="10" rx="2" />
  </> },
  "action-tracker": { tone: "blue", art: <>
    <rect x="3" y="3" width="18" height="19" rx="4" />
    <rect x="8" y="1" width="8" height="5" rx="2" fill={accent} />
    <path d="m7 13 3.5 3.5L17 10" fill="none" stroke={paper} strokeWidth="2.5" />
  </> },
  "document-registry": { tone: "orange", art: <>
    <path d="M1 7q0-3 3-3h5l3 3h8q3 0 3 3v8H1Z" fill={accent} />
    <rect x="4" y="9" width="16" height="7" rx="1" fill={paper} />
    <rect x="1" y="11" width="22" height="10" rx="3" />
  </> },
  "document-review": { tone: "teal", art: <>
    <path d="M3 5q0-3 3-3h8l6 6v11q0 3-3 3H6q-3 0-3-3Z" />
    <path d="M14 2v4q0 2 2 2h4Z" fill={accent} />
    <path d="m7 14 3 3 6-6" fill="none" stroke={paper} />
  </> },
  "finance-actuals": { tone: "blue", art: <>
    <rect x="2" y="11" width="5" height="10" rx="1.5" fill={accent} />
    <rect x="9.5" y="3" width="5" height="18" rx="1.5" />
    <rect x="17" y="7" width="5" height="14" rx="1.5" fill={accent} />
  </> },
  "finance-forecast": { tone: "green", art: <>
    <path d="m2 16 7-7 5 4 8-8v15a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z" fill={accent} />
    <path d="m2 16 7-7 5 4 8-8m-6 0h6v6" fill="none" stroke="currentColor" strokeWidth="2.5" />
  </> },
  "finance-planner": { tone: "violet", art: <>
    <path d="M11 3a9.5 9.5 0 1 0 10 10H11Z" />
    <path d="M13 1v10h10A10 10 0 0 0 13 1Z" fill={accent} />
  </> },
  "finance-spend-tool": { tone: "orange", art: <>
    <path d="M4 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v18l-4-2-4 2-4-2-4 2Z" />
    <path d="M8 7h8m-8 4h8" stroke={paper} />
    <path d="M8 15h4" stroke={accent} />
  </> },
  "finance-reports": { tone: "teal", art: <>
    <rect x="3" y="2" width="18" height="20" rx="3" />
    <path d="M7.5 7h6" stroke={accent} strokeWidth="2.5" />
    <path d="M8 17v-3m4 3v-6m4 6v-4" stroke={paper} strokeWidth="2.5" />
  </> },
  "finance-close": { tone: "blue", art: <>
    <rect x="2" y="4" width="20" height="18" rx="4" />
    <path d="M7 2v5m10-5v5" stroke={accent} strokeWidth="3" />
    <path d="M12 10v5l3 1.5" stroke={paper} fill="none" />
  </> },
  "service-desk": { tone: "blue", art: <>
    <path d="M3 14v-2a9 9 0 0 1 18 0v5q0 4-5 4h-4" fill="none" stroke="currentColor" strokeWidth="2.5" />
    <rect x="1" y="10" width="6" height="8.5" rx="2" fill={accent} />
    <rect x="17" y="10" width="6" height="8.5" rx="2" fill={accent} />
    <rect x="10" y="19" width="6" height="4" rx="2" />
  </> },
  "asset-register": { tone: "orange", art: <>
    <path d="m12 1 10 5.5v11L12 23 2 17.5v-11Z" />
    <path d="m12 1 10 5.5L12 12 2 6.5Z" fill={accent} />
    <path d="m7 4 10 5.3V14" stroke={paper} fill="none" />
  </> },
  "supplier-directory": { tone: "teal", art: <>
    <rect x="13" y="8" width="9" height="14" rx="2" fill={accent} />
    <rect x="2" y="2" width="13" height="20" rx="2" />
    <path d="M6 7h.5m4 0h.5M6 11h.5m4 0h.5M6 15h.5m4 0h.5" stroke={paper} />
  </> },
  "resource-bookings": { tone: "rose", art: <>
    <rect x="2" y="4" width="20" height="18" rx="4" />
    <path d="M2 9V8q0-4 4-4h12q4 0 4 4v1Z" fill={accent} />
    <path d="M7 2v4m10-4v4" stroke="currentColor" />
    <rect x="6" y="12" width="6" height="6" rx="1" fill={paper} />
  </> },
  "stock-control": { tone: "orange", art: <>
    <rect x="7" y="2" width="10" height="9" rx="2" fill={accent} />
    <rect x="1" y="13" width="10" height="9" rx="2" /><rect x="13" y="13" width="10" height="9" rx="2" />
    <path d="M12 3v2M6 14v2m12-2v2" stroke={paper} />
  </> },
  "knowledge-base": { tone: "violet", art: <>
    <path d="M1 4q6-2 10 1v16q-4-3-10-1Z" />
    <path d="M23 4q-6-2-10 1v16q4-3 10-1Z" fill={accent} />
  </> },
  "decision-log": { tone: "green", art: <>
    <rect x="4" y="2" width="17" height="20" rx="3" />
    <path d="M3 7h4m-4 5h4m-4 5h4" stroke={accent} strokeWidth="2.5" />
    <path d="M11 2h6v12l-3-2-3 2Z" fill={paper} />
  </> },
  "risk-register": { tone: "rose", art: <>
    <path d="M12 1 22 5v5q0 8-10 13Q2 18 2 10V5Z" />
    <path d="M12 1 22 5v5q0 8-10 13Z" fill={accent} />
    <path d="M12 7v5m0 4v.2" stroke={paper} strokeWidth="2.6" />
  </> },
};

export function ToolIcon({ id, compact = false }: { id: string; compact?: boolean }) {
  const className = compact ? "tool-icon workspace-nav-icon" : "tool-icon catalog-symbol";
  if (!Object.hasOwn(icons, id)) return <Wrench className={className} aria-hidden />;
  return <MinimalIcon icon={icons[id as ToolId]} className={className} />;
}
