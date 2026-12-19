import { assistantEnabled } from "@/lib/assistant-settings";
import Link from "next/link";
import { ArrowRight, Bell, ChevronRight } from "lucide-react";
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
import { listAssignedWork, workKinds, type WorkItem } from "@/lib/work-queue";
import { withWorkOrigin } from "@/lib/work-navigation";
import { workDate } from "@/lib/team-tools";
import { WorkDeadline } from "./work-deadline";
import { NavIcon } from "./sidebar-icons";
import { AiWorkspace, AskDaywideButton, DaywideHomeLink } from "./ai-sidebar";
import { sidebarSettings } from "@/lib/sidebar";
import { SidebarLinks, CustomiseSidebar } from "./sidebar-shortcuts";
import { WorkspaceNavigation } from "./workspace-navigation";
import { MenuDisclosure } from "./menu-disclosure";
import { TestProfilePicker } from "./test-profile-picker";

function HomeWork({ items }: { items: WorkItem[] }) {
  if (!items.length) return null;
  const today = workDate();
  return <section className="home-work" aria-label="Assigned work">
    <header><h2>Needs action <span>{items.length}</span></h2>
      <Link href="/work">Work queue <ArrowRight size={14} /></Link>
    </header>
    <ul>{items.slice(0, 2).map((item) => <li key={item.id}>
      <Link href={withWorkOrigin(item.href, { from: "home" })}>
        <strong>{item.title}</strong>
        {item.due ? <WorkDeadline due={item.due} today={today} /> : <small>{workKinds[item.kind]}</small>}
        <ChevronRight size={15} />
      </Link>
    </li>)}</ul>
  </section>;
}

function WorkspaceActions({ attentionCount, showAssistant, mobile = false }: {
  attentionCount: number; showAssistant: boolean; mobile?: boolean;
}) {
  return <div className={`workspace-ai-action ${mobile ? "workspace-header-actions" : "workspace-page-actions"}`}>
    <Link className="workspace-alert" href="/work" aria-label={`Needs action${attentionCount ? `, ${attentionCount} ${attentionCount === 1 ? "item" : "items"}` : ", no items"}`}>
      <Bell size={18} strokeWidth={1.7} aria-hidden="true" />
      {attentionCount > 0 && <span className="workspace-alert-count" aria-hidden="true">{attentionCount > 99 ? "99+" : attentionCount}</span>}
      <span className="workspace-action-tooltip" aria-hidden="true">Needs action</span>
    </Link>
    {showAssistant && <AskDaywideButton compact />}
  </div>;
}

export async function Shell({ actor, section, children }: { actor: Actor; section: "home" | "maps" | "work" | "processes" | "objects" | "tools" | "agents" | "modules" | "landscape" | "templates" | "manage" | "accounts" | "account" | "ai-activity" | "admin" | "tables" | "permissions"; children: ReactNode }) {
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
  const assistant = assistantEnabled();
  const chatScoringAvailable = assistant && Boolean(await chatScoringPilot());
  const assigned = listAssignedWork(actor, listCases(actor));
  const showAssistant = assistant && section !== "home" && section !== "maps";
  const content = <>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <DaywideHomeLink actorId={assistant ? actor.id : undefined} />
        <WorkspaceActions attentionCount={assigned.length} showAssistant={showAssistant} mobile />
        <WorkspaceNavigation key={section}>
          <Link href="/" aria-label="Home" aria-current={section === "home" ? "page" : undefined}><NavIcon name="home" /><span className="workspace-nav-label">Home</span></Link>
          <SidebarLinks items={sidebarSettings(actor).items} section={section} />
          <MenuDisclosure className="workspace-nav-more">
            <summary aria-label="More" data-active={["tables", "landscape", "ai-activity", "permissions", "manage"].includes(section)}><NavIcon name="more" /><span className="workspace-nav-label">More</span><span className="workspace-more-chevron" aria-hidden="true" /></summary>
            <div>
              <Link href="/tables" aria-current={section === "tables" ? "page" : undefined}><NavIcon name="tables" />Tables</Link>
              <Link href="/process-landscape" aria-current={section === "landscape" ? "page" : undefined}><NavIcon name="landscape" />Process landscape</Link>
              <Link href="/ai-activity" aria-current={section === "ai-activity" ? "page" : undefined}><NavIcon name="activity" />AI activity</Link>
              {canManagePermissions && <Link href="/admin/permissions" aria-current={section === "permissions" ? "page" : undefined}><NavIcon name="permissions" />Permissions</Link>}
              {showManagement && <Link href="/manage" aria-current={section === "manage" ? "page" : undefined}><NavIcon name="manage" />Management</Link>}
            </div>
          </MenuDisclosure>
          <CustomiseSidebar />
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
            {!session?.impersonating && <Link href="/account" aria-current={section === "account" ? "page" : undefined}><NavIcon name="account" />My account</Link>}
            {canAdminister && <Link href="/admin"
              aria-current={section === "admin" ? "page" : undefined}><NavIcon name="admin" />Administration</Link>}
            {actor.role === "function_owner" && <Link href="/accounts" aria-current={section === "accounts" ? "page" : undefined}><NavIcon name="accounts" />Accounts</Link>}
            {profiles.length > 0 ? <div className="account-test-profiles">
              <TestProfilePicker key={actor.id} action={switchTestProfile} selected={selectedProfile} label="Test as"
                profiles={[{ key: "owner", label: "Your admin account" }, ...profiles.map((profile) => ({ key: profile.key, label: roleLabel[profile.role] }))]} />
            </div> : showDevProfiles && <div className="account-test-profiles">
              <TestProfilePicker key={actor.id} action={loginAsDevProfile} profiles={devProfiles} selected={dev?.key} />
            </div>}
            {session?.impersonating && <form action={returnToTestOwner} className="account-return">
              <button type="submit"><NavIcon name="back" />Return to admin</button>
            </form>}
            <form action={logout} className="account-sign-out"><button type="submit"><NavIcon name="logout" />Sign out</button></form>
          </section>
        </div>
      </div>
    </header>
    <main className="page" id="main-content" tabIndex={-1}>
      <WorkspaceActions attentionCount={assigned.length} showAssistant={showAssistant} />
      {!assistant && section==="home" ? <section className="panel content-panel">
        <h1>Welcome, {nameParts[0]}.</h1>
        <p className="muted">The AI assistant is turned off for this workspace.</p>
        <div className="button-group">
          <Link className="button button-primary" href="/work">View my work</Link>
          <Link className="button button-secondary" href="/processes">Browse request forms</Link>
          <Link className="button button-secondary" href="/tools">Browse tools</Link>
        </div>
        <HomeWork items={assigned}/>
      </section> : children}
    </main>
  </>;
  // Processes has its own composer. Keep workspace conversations intact for other pages.
  return <div className="workspace" data-section={section}>
    {!assistant || section === "maps" ? content : <AiWorkspace key={actor.id} actorId={actor.id} canCreate={actor.role === "function_owner"}
      canConfigureAi={canAdminister} aiAvailable={aiProviderAvailable()}
      chatScoringAvailable={chatScoringAvailable} home={section === "home"}
      firstName={nameParts[0]} homeWork={section === "home" ? <HomeWork items={assigned} /> : null}>{content}</AiWorkspace>}
  </div>;
}
