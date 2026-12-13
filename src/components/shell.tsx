import Link from "next/link";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { loginAsDevProfile, logout, returnToTestOwner, switchTestProfile } from "../../app/actions";
import { roleLabel, type Actor } from "@/lib/accounts";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { chatScoringPilot } from "@/lib/ai-chat-scoring";
import { testProfileActor, testProfiles } from "@/lib/test-profiles";
import { currentWebSession } from "@/lib/web-auth";
import { activeDevProfile, devLauncherAllowed, devProfiles } from "@/lib/dev-profiles";
import { listCases, listManagedDomains } from "@/lib/workflow";
import { listAssignedWork } from "@/lib/work-queue";
import { Brand } from "./brand";
import { AiWorkspace, AskWorkshapeButton } from "./ai-sidebar";
import { WorkspaceNavigation } from "./workspace-navigation";
import { MenuDisclosure } from "./menu-disclosure";
import { TestProfilePicker } from "./test-profile-picker";

function NavIcon({ name }: { name: "home" | "work" | "forms" | "tools" | "departments" | "more" }) {
  const paths = { home: "M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z", work: "M4 6h16v14H4z M8 6V4h8v2 M4 11h16",
    forms: "M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h7", tools: "M14 5a4 4 0 0 0-4 5L4 16l4 4 6-6a4 4 0 0 0 5-5l-3 3-3-3z",
    departments: "M4 20V6h7v14 M11 10h9v10 M7 9h1 M7 13h1 M14 13h3 M14 16h3", more: "M5 12h.01 M12 12h.01 M19 12h.01" };
  return <svg className="workspace-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function WorkspaceActions({ attentionCount, showAssistant, mobile = false }: {
  attentionCount: number; showAssistant: boolean; mobile?: boolean;
}) {
  return <div className={`workspace-ai-action ${mobile ? "workspace-header-actions" : "workspace-page-actions"}`}>
    <Link className="workspace-alert" href="/work" aria-label={`Needs action${attentionCount ? `, ${attentionCount} ${attentionCount === 1 ? "item" : "items"}` : ", no items"}`}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 20h4" /></svg>
      {attentionCount > 0 && <span className="workspace-alert-count" aria-hidden="true">{attentionCount > 99 ? "99+" : attentionCount}</span>}
      <span className="workspace-action-tooltip" aria-hidden="true">Needs action</span>
    </Link>
    {showAssistant && <AskWorkshapeButton compact />}
  </div>;
}

export async function Shell({ actor, section, children }: { actor: Actor; section: "home" | "work" | "processes" | "objects" | "tools" | "agents" | "modules" | "landscape" | "templates" | "manage" | "accounts" | "account" | "ai-activity" | "admin" | "tables" | "permissions"; children: ReactNode }) {
  const session = await currentWebSession();
  const profiles = session?.canUseTestProfiles
    ? testProfiles.filter(({ key }) => testProfileActor(key)) : [];
  const showDevProfiles = devLauncherAllowed(await headers());
  const dev = showDevProfiles ? activeDevProfile(actor) : undefined;
  const selectedProfile = session?.impersonating ? profiles.find(({ key }) => testProfileActor(key)?.id === actor.id)?.key : "owner";
  const nameParts = actor.name.trim().split(/\s+/);
  const initials = [nameParts[0], ...(nameParts.length > 1 ? [nameParts.at(-1)!] : [])]
    .map((part) => Array.from(part)[0] ?? "").join("").toUpperCase();
  const testing = session?.impersonating || Boolean(dev);
  const canAdminister = actor.role === "function_owner" && !session?.impersonating;
  const canManagePermissions = canAdminister || listManagedDomains(actor).length > 0;
  const showManagement = process.env.WORKSHAPE_SHOW_MANAGEMENT === "1" && ["function_owner", "hr"].includes(actor.role);
  const chatScoringAvailable = Boolean(await chatScoringPilot());
  const attentionCount = listAssignedWork(actor, listCases(actor)).length;
  return <div className="workspace">
    <AiWorkspace key={actor.id} actorId={actor.id} canCreate={actor.role === "function_owner"}
      canConfigureAi={canAdminister} aiAvailable={aiProviderAvailable()}
      chatScoringAvailable={chatScoringAvailable} home={section === "home"}>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" aria-label="Workshape home" title="Workshape home"><Brand /></Link>
        <WorkspaceActions attentionCount={attentionCount} showAssistant={section !== "home"} mobile />
        <WorkspaceNavigation key={section}>
          <Link href="/" aria-label="Home" aria-current={section === "home" ? "page" : undefined}><NavIcon name="home" /><span className="workspace-nav-label">Home</span></Link>
          <Link href="/work" aria-label="Work" aria-current={section === "work" ? "page" : undefined}><NavIcon name="work" /><span className="workspace-nav-label">Work</span></Link>
          <Link href="/processes" aria-label="Request forms" aria-current={section === "processes" ? "location" : undefined}><NavIcon name="forms" /><span className="workspace-nav-label">Request forms</span></Link>
          <Link href="/tools" aria-label="Tools" aria-current={section === "tools" || section === "objects" ? "location" : undefined}><NavIcon name="tools" /><span className="workspace-nav-label">Tools</span></Link>
          <Link href="/modules" aria-label="Departments" aria-current={["modules", "agents", "templates"].includes(section)
            ? (section === "modules" ? "page" : "location") : undefined}><NavIcon name="departments" /><span className="workspace-nav-label">Departments</span></Link>
          <MenuDisclosure className="workspace-nav-more">
            <summary aria-label="More" data-active={["tables", "landscape", "ai-activity", "permissions", "manage"].includes(section)}><NavIcon name="more" /><span className="workspace-nav-label">More</span><span className="workspace-more-chevron" aria-hidden="true" /></summary>
            <div>
              <Link href="/tables" aria-current={section === "tables" ? "page" : undefined}>Tables</Link>
              <Link href="/process-landscape" aria-current={section === "landscape" ? "page" : undefined}>Process landscape</Link>
              <Link href="/ai-activity" aria-current={section === "ai-activity" ? "page" : undefined}>AI activity</Link>
              {canManagePermissions && <Link href="/admin/permissions" aria-current={section === "permissions" ? "page" : undefined}>Permissions</Link>}
              {showManagement && <Link href="/manage" aria-current={section === "manage" ? "page" : undefined}>Management</Link>}
            </div>
          </MenuDisclosure>
        </WorkspaceNavigation>
        <div className="user-area">
          <button type="button" className="account-trigger" popoverTarget="workspace-account" aria-label="Account options" title={`${actor.name} · ${testing ? "Local test · " : ""}${roleLabel[actor.role]}`}>
            <span className="user-avatar" data-testing={testing || undefined} aria-hidden="true">{initials}</span>
            <span className="account-trigger-copy"><strong>{actor.name}</strong><small>{testing ? "Test · " : ""}{roleLabel[actor.role]}</small></span>
            <span className="account-chevron" aria-hidden="true" />
          </button>
          <section key={`${actor.id}:${section}`} id="workspace-account" className="account-popover" popover="auto" aria-label="Account options">
            <div className="account-popover-identity"><span className="user-avatar" aria-hidden="true">{initials}</span>
              <div><strong>{actor.name}</strong><small>{roleLabel[actor.role]}</small>
                {testing && <span className="test-profile-badge">Local test</span>}</div></div>
            {!session?.impersonating && <Link href="/account" aria-current={section === "account" ? "page" : undefined}>My account</Link>}
            {canAdminister && <Link href="/admin"
              aria-current={section === "admin" ? "page" : undefined}>Administration</Link>}
            {actor.role === "function_owner" && <Link href="/accounts" aria-current={section === "accounts" ? "page" : undefined}>Accounts</Link>}
            {profiles.length > 0 ? <div className="account-test-profiles">
              <TestProfilePicker key={actor.id} action={switchTestProfile} selected={selectedProfile} label="Test as"
                profiles={[{ key: "owner", label: "Your admin account" }, ...profiles.map((profile) => ({ key: profile.key, label: roleLabel[profile.role] }))]} />
            </div> : showDevProfiles && <div className="account-test-profiles">
              <TestProfilePicker key={actor.id} action={loginAsDevProfile} profiles={devProfiles} selected={dev?.key} />
            </div>}
            <form action={logout} className="account-sign-out"><button type="submit">Sign out</button></form>
          </section>
        </div>
      </div>
    </header>
    <main className="page" id="main-content" tabIndex={-1}>
      <WorkspaceActions attentionCount={attentionCount} showAssistant={section !== "home"} />
      {testing && <section className="notice test-profile-bar" aria-label="Active test profile">
        <p><span className="test-profile-badge">Local test</span> Testing as <strong>{actor.name}</strong> · {roleLabel[actor.role]}. Activity is recorded under this profile.</p>
        {session?.impersonating && <form action={returnToTestOwner}>
          <button className="button button-secondary" type="submit">Return to admin</button>
        </form>}
      </section>}
      {children}
    </main>
    </AiWorkspace>
  </div>;
}
