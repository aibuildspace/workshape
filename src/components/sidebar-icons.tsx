import { accent, paper, MinimalIcon, type IconArt } from "./minimal-icon";

const icons = {
  home: { tone: "teal", art: <>
    <path d="M4 10h16v10q0 2-2 2h-4v-7h-4v7H6q-2 0-2-2Z" />
    <path d="M1 11 11 2a1.5 1.5 0 0 1 2 0l10 9-2 2H3Z" fill={accent} />
  </> },
  maps: { tone: "violet", art: <>
    <path d="M6 9v6q0 3 3 3h6M9 6h6q3 0 3 3v6" fill="none" stroke={accent} strokeWidth="2.5" />
    <rect x="1.5" y="1.5" width="9" height="9" rx="2.5" />
    <rect x="13.5" y="13.5" width="9" height="9" rx="2.5" />
  </> },
  work: { tone: "blue", art: <>
    <rect x="8" y="3" width="8" height="6" rx="2" fill="none" stroke="currentColor" />
    <rect x="1" y="6" width="22" height="15" rx="3" />
    <path d="M1 10q0-4 4-4h14q4 0 4 4v3H1Z" fill={accent} />
    <rect x="10" y="11" width="4" height="5" rx="1" fill={paper} />
  </> },
  processes: { tone: "orange", art: <>
    <path d="M3 5q0-3 3-3h8l7 7v10q0 3-3 3H6q-3 0-3-3Z" />
    <path d="M14 2v5q0 2 2 2h5Z" fill={accent} />
    <path d="M8 12h8m-8 5h5" stroke={paper} />
  </> },
  tools: { tone: "teal", art: <>
    <path d="M10 10a7 7 0 0 1 9-8l-5 5 3 3 5-5a7 7 0 0 1-8 9l-7 7a3 3 0 0 1-4-4Z" />
    <circle cx="5.5" cy="18.5" r="1.5" fill={accent} />
  </> },
  modules: { tone: "blue", art: <>
    <rect x="12" y="8" width="10" height="14" rx="2" fill={accent} />
    <path d="M2 4q0-2 2-2h9q2 0 2 2v18h-5v-5H7v5H2Z" />
    <path d="M6 7h.5m4 0h.5M6 12h.5m4 0h.5" stroke={paper} />
  </> },
  more: { tone: "slate", art: <>
    <circle cx="4" cy="12" r="2.5" /><circle cx="12" cy="12" r="2.5" fill={accent} /><circle cx="20" cy="12" r="2.5" />
  </> },
  customise: { tone: "slate", art: <>
    <path d="M2 7h20M2 17h20" stroke={accent} strokeWidth="3" />
    <circle cx="8" cy="7" r="4" /><circle cx="16" cy="17" r="4" />
  </> },
  collapse: { tone: "slate", art: <>
    <rect x="1" y="3" width="22" height="18" rx="4" fill={accent} />
    <path d="M5 3h4v18H5q-4 0-4-4V7q0-4 4-4Z" />
    <path d="m14 9 3 3-3 3" fill="none" stroke={paper} />
  </> },
  tables: { tone: "green", art: <>
    <rect x="1" y="3" width="22" height="18" rx="3" />
    <path d="M1 9V6q0-3 3-3h16q3 0 3 3v3Z" fill={accent} />
    <path d="M1 9h22M1 15h22M9 9v12" stroke={paper} />
  </> },
  landscape: { tone: "blue", art: <>
    <path d="m1 5 7-3v17l-7 3Zm15 0 7-3v17l-7 3Z" />
    <path d="m8 2 8 3v17l-8-3Z" fill={accent} />
  </> },
  activity: { tone: "violet", art: <>
    <path d="M10 3Q11 12 20 13 11 14 10 23 9 14 0 13 9 12 10 3Z" />
    <path d="M19 0q.7 4.3 5 5-4.3.7-5 5-.7-4.3-5-5 4.3-.7 5-5Z" fill={accent} />
  </> },
  permissions: { tone: "orange", art: <>
    <path d="M6 12V8a6 6 0 0 1 12 0v4" stroke={accent} strokeWidth="3" fill="none" />
    <rect x="3" y="9" width="18" height="13" rx="3" />
    <path d="M12 14v3" stroke={paper} strokeWidth="3" />
  </> },
  manage: { tone: "teal", art: <>
    <rect x="2" y="2" width="9" height="12" rx="2" /><rect x="13" y="10" width="9" height="12" rx="2" />
    <rect x="2" y="16" width="9" height="6" rx="2" fill={accent} /><rect x="13" y="2" width="9" height="6" rx="2" fill={accent} />
  </> },
  account: { tone: "blue", art: <>
    <circle cx="12" cy="7" r="5" fill={accent} /><path d="M3 22v-1a9 7 0 0 1 18 0v1Z" />
  </> },
  admin: { tone: "teal", art: <>
    <path d="M12 1 22 5v5q0 8-10 13Q2 18 2 10V5Z" />
    <path d="M12 1 22 5v5q0 8-10 13Z" fill={accent} />
    <path d="m7.5 11.5 3 3 6-6" stroke={paper} fill="none" />
  </> },
  accounts: { tone: "violet", art: <>
    <g fill={accent}><circle cx="17" cy="8" r="4" /><path d="M11 21v-2a6 6 0 0 1 12 0v2Z" /></g>
    <circle cx="8" cy="8" r="4.5" /><path d="M1 21v-1a7 6 0 0 1 14 0v1Z" />
  </> },
  back: { tone: "slate", art: <>
    <path d="M7 8h8q6 0 6 6v5" stroke={accent} strokeWidth="4" fill="none" />
    <path d="M10 1 1 8l9 7Z" />
  </> },
  logout: { tone: "rose", art: <>
    <path d="M12 2H5q-3 0-3 3v14q0 3 3 3h7v-3H6V5h6Z" fill={accent} />
    <path d="M9 10h7V5l8 7-8 7v-5H9Z" />
  </> },
} satisfies Record<string, IconArt>;

export function NavIcon({ name }: { name: keyof typeof icons }) {
  return <MinimalIcon icon={icons[name]} className="workspace-nav-icon" />;
}

export function PageShortcutIcon({ page }: { page: string }) {
  switch (page) {
    case "maps": case "work": case "processes": case "tools": case "modules":
      return <NavIcon name={page} />;
    default: return <NavIcon name="tools" />;
  }
}
