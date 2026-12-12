import Link from "next/link";
import type { ReactNode } from "react";
import { logout, returnToTestOwner, switchTestProfile } from "../../app/actions";
import { roleLabel, type Actor } from "@/lib/accounts";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { chatJudgeAvailable } from "@/lib/ai-chat-judge";
import { chatScoringPilot } from "@/lib/ai-chat-scoring";
import { testProfileActor, testProfiles } from "@/lib/test-profiles";
import { currentWebSession } from "@/lib/web-auth";
import { listManagedDomains } from "@/lib/workflow";
import { Brand } from "./brand";
import { AiWorkspace, AskWorkshapeButton } from "./ai-sidebar";

export async function Shell({ actor, section, children }: { actor: Actor; section: "home" | "work" | "processes" | "objects" | "tools" | "agents" | "modules" | "landscape" | "templates" | "manage" | "accounts" | "account" | "ai-activity" | "admin" | "tables" | "permissions"; children: ReactNode }) {
  const session = await currentWebSession();
  const profiles = session?.canUseTestProfiles && !session.impersonating
    ? testProfiles.filter(({ key }) => testProfileActor(key)) : [];
  const canAdminister = actor.role === "function_owner" && !session?.impersonating;
  const canManagePermissions = canAdminister || listManagedDomains(actor).length > 0;
  const chatScoringAvailable = Boolean(await chatScoringPilot());
  return <div className="workspace">
    <AiWorkspace key={actor.id} actorId={actor.id} canCreate={actor.role === "function_owner"}
      canConfigureAi={canAdminister} aiAvailable={aiProviderAvailable()} assessmentExampleAvailable={canAdminister && chatJudgeAvailable()}
      chatScoringAvailable={chatScoringAvailable}>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" aria-label="Workshape home"><Brand /></Link>
        <nav aria-label="Main navigation">
          <Link href="/" aria-current={section === "home" ? "page" : undefined}>Home</Link>
          <Link href="/work" aria-current={section === "work" ? "page" : undefined}>Work</Link>
          <Link href="/processes" aria-current={section === "processes" ? "location" : undefined}>Apps</Link>
          <Link href="/modules" aria-current={["modules", "objects", "tools", "agents", "templates"].includes(section)
            ? (section === "modules" ? "page" : "location") : undefined}>Departments</Link>
          <Link href="/tables" aria-current={section === "tables" ? "page" : undefined}>Tables</Link>
          <Link href="/process-landscape" aria-current={section === "landscape" ? "page" : undefined}>Process landscape</Link>
          {canManagePermissions && <Link href="/admin/permissions" aria-current={section === "permissions" ? "page" : undefined}>Permissions</Link>}
          {process.env.WORKSHAPE_SHOW_MANAGEMENT === "1" && ["function_owner", "hr"].includes(actor.role) &&
            <Link href="/manage" aria-current={section === "manage" ? "page" : undefined}>Management</Link>}
        </nav>
        <div className="user-area">
          <AskWorkshapeButton compact />
          <button type="button" className="account-trigger" popoverTarget="workspace-account" aria-label="Account options">
            <span className="user-avatar" aria-hidden="true">{actor.name.trim().slice(0, 1).toUpperCase()}</span>
            <span className="account-chevron" aria-hidden="true" />
          </button>
          <section key={`${actor.id}:${section}`} id="workspace-account" className="account-popover" popover="auto" aria-label="Account options">
            <div className="account-popover-identity"><strong>{actor.name}</strong><small>{roleLabel[actor.role]}</small></div>
            {!session?.impersonating && <Link href="/account" aria-current={section === "account" ? "page" : undefined}>My account</Link>}
            <Link href="/ai-activity" aria-current={section === "ai-activity" ? "page" : undefined}>AI activity</Link>
            {canAdminister && <Link href="/admin"
              aria-current={section === "admin" ? "page" : undefined}>Administration</Link>}
            {actor.role === "function_owner" && <Link href="/accounts" aria-current={section === "accounts" ? "page" : undefined}>Accounts</Link>}
            <form action={logout}><button type="submit">Sign out</button></form>
            {profiles.length > 0 && <form className="account-test-profiles" action={switchTestProfile}>
              <p id="account-test-label">Test as</p>
              <div role="group" aria-labelledby="account-test-label">
                {profiles.map((profile) => <button type="submit" key={profile.key} name="profile" value={profile.key}>
                  {roleLabel[profile.role]}
                </button>)}
              </div>
            </form>}
          </section>
        </div>
      </div>
    </header>
    <main className="page" id="main-content" tabIndex={-1}>
      {session?.impersonating && <section className="notice test-profile-bar" aria-label="Active test profile">
        <p>Testing as <strong>{actor.name}</strong>. Activity is recorded under this profile.</p>
        <form action={returnToTestOwner}>
          <button className="button button-secondary" type="submit">Return to admin</button>
        </form>
      </section>}
      {children}
    </main>
    </AiWorkspace>
  </div>;
}
