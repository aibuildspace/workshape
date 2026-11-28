import Link from "next/link";
import type { ReactNode } from "react";
import { logout, returnToTestOwner, switchTestProfile } from "../../app/actions";
import { roleLabel, type Actor } from "@/lib/accounts";
import { testProfileActor, testProfiles } from "@/lib/test-profiles";
import { currentWebSession } from "@/lib/web-auth";
import { listEditableProcesses } from "@/lib/workflow";
import { Brand } from "./brand";

export async function Shell({ actor, section, children }: { actor: Actor; section: "home" | "work" | "processes" | "manage" | "accounts" | "account"; children: ReactNode }) {
  const showManagement = actor.role === "function_owner" || (actor.role === "hr" && listEditableProcesses(actor).length > 0);
  const session = await currentWebSession();
  const profiles = session?.canUseTestProfiles && !session.impersonating
    ? testProfiles.filter(({ key }) => testProfileActor(key)) : [];
  return <div className="workspace">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/" aria-label="Workshape home"><Brand /></Link>
        <nav aria-label="Main navigation">
          <Link href="/" aria-current={section === "home" ? "page" : undefined}>Home</Link>
          <Link href="/work" aria-current={section === "work" ? "page" : undefined}>Work queue</Link>
          <Link href="/processes" aria-current={section === "processes" ? "page" : undefined}>Processes</Link>
          {showManagement && <Link href="/manage" aria-current={section === "manage" ? "page" : undefined}>Management</Link>}
          {actor.role === "function_owner" && <Link href="/accounts" aria-current={section === "accounts" ? "page" : undefined}>Accounts</Link>}
        </nav>
        <div className="user-area">
          <button type="button" className="account-trigger" popoverTarget="workspace-account" aria-label="Account options">
            <span className="user-avatar" aria-hidden="true">{actor.name.trim().slice(0, 1).toUpperCase()}</span>
            <span className="account-trigger-name">{actor.name}</span>
            <span className="account-chevron" aria-hidden="true" />
          </button>
          <section key={`${actor.id}:${section}`} id="workspace-account" className="account-popover" popover="auto" aria-label="Account options">
            <div className="account-popover-identity"><strong>{actor.name}</strong><small>{roleLabel[actor.role]}</small></div>
            {!session?.impersonating && <Link href="/account" aria-current={section === "account" ? "page" : undefined}>My account</Link>}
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
  </div>;
}
