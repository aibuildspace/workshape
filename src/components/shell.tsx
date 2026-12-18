import Link from "next/link";
import { ArrowRight, Bell, BriefcaseBusiness, Building2, ChevronRight, Ellipsis, FileText, House, Workflow, Wrench } from "lucide-react";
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
import { Brand } from "./brand";
import { AiWorkspace, AskWorkshapeButton } from "./ai-sidebar";
import { WorkspaceNavigation } from "./workspace-navigation";
import { MenuDisclosure } from "./menu-disclosure";
import { TestProfilePicker } from "./test-profile-picker";

const navIcons = { home: House, maps: Workflow, work: BriefcaseBusiness, forms: FileText, tools: Wrench, departments: Building2, more: Ellipsis };
function NavIcon({ name }: { name: keyof typeof navIcons }) {
  const Icon = navIcons[name];
  return <Icon className="workspace-nav-icon" strokeWidth={1.7} aria-hidden="true" />;
}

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
    {showAssistant && <AskWorkshapeButton compact />}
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
  const chatScoringAvailable = Boolean(await chatScoringPilot());
  const assigned = listAssignedWork(actor, listCases(actor));
  return <div className="workspace" data-section={section}>
    <AiWorkspace key={actor.id} actorId={actor.id} canCreate={actor.role === "function_owner"}
      canConfigureAi={canAdminister} aiAvailable={aiProviderAvailable()}
      chatScoringAvailable={chatScoringAvailable} home={section === "home"}
      firstName={nameParts[0]} homeWork={section === "home" ? <HomeWork items={assigned} /> : null}>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" aria-label="Workshape home" title="Workshape home"><Brand /></Link>
        <WorkspaceActions attentionCount={assigned.length} showAssistant={section !== "home"} mobile />
        <WorkspaceNavigation key={section}>
          <Link href="/" aria-label="Home" aria-current={section === "home" ? "page" : undefined}><NavIcon name="home" /><span className="workspace-nav-label">Home</span></Link>
          <Link href="/maps" aria-label="Processes" aria-current={section === "maps" ? "page" : undefined}><NavIcon name="maps" /><span className="workspace-nav-label">Processes</span></Link>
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
            {session?.impersonating && <form action={returnToTestOwner} className="account-return">
              <button type="submit">Return to admin</button>
            </form>}
            <form action={logout} className="account-sign-out"><button type="submit">Sign out</button></form>
          </section>
        </div>
      </div>
    </header>
    <main className="page" id="main-content" tabIndex={-1}>
      <WorkspaceActions attentionCount={assigned.length} showAssistant={section !== "home"} />
      {children}
    </main>
    </AiWorkspace>
  </div>;
}
