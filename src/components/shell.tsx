import Link from "next/link";
import type { ReactNode } from "react";
import { logout } from "../../app/actions";
import { roleLabel, type Actor } from "@/lib/accounts";
import { Brand } from "./brand";
import { AiSidebar } from "./ai-sidebar";

export async function Shell({ actor, section, children }: { actor: Actor; section: "home" | "work" | "processes" | "manage" | "accounts" | "account"; children: ReactNode }) {
  return <div className="workspace">
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <header className={`topbar${section === "home" ? " home-topbar" : ""}`}>
      <div className="topbar-inner">
        <Link href="/" aria-label="Workshape home"><Brand /></Link>
        <nav aria-label="Main navigation">
          <Link href="/" aria-current={section === "home" ? "page" : undefined}>Home</Link>
          <Link href="/work" aria-current={section === "work" ? "page" : undefined}>Work queue</Link>
          <Link href="/processes" aria-current={section === "processes" ? "page" : undefined}>Apps</Link>
          {actor.role === "function_owner" && <Link href="/accounts" aria-current={section === "accounts" ? "page" : undefined}>Accounts</Link>}
        </nav>
        <div className="user-area">
          {process.env.OPENAI_API_KEY && <AiSidebar actorId={actor.id} canCreate={actor.role === "function_owner"} />}
          <details className="account-menu">
            <summary aria-label={`Account menu for ${actor.name}`} title={actor.name}>
              <span className="user-avatar" aria-hidden="true">{actor.name.trim().slice(0, 1).toUpperCase()}</span>
              <span className="sr-only">Account menu</span>
            </summary>
            <div className="account-menu-panel">
              <div className="account-menu-identity"><strong>{actor.name}</strong><small>{roleLabel[actor.role]}</small></div>
              <Link href="/account" aria-current={section === "account" ? "page" : undefined}>My account</Link>
              <form action={logout}><button type="submit">Sign out</button></form>
            </div>
          </details>
        </div>
      </div>
    </header>
    <main className="page" id="main-content" tabIndex={-1}>{children}</main>
  </div>;
}
