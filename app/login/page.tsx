import { headers } from "next/headers";
import { loginAsDevProfile } from "@/../app/actions";
import { devLauncherAllowed, devProfiles } from "@/lib/dev-profiles";
import { redirect } from "next/navigation";
import { Brand } from "@/components/brand";
import { SignIn } from "@/components/forms";
import { hasAccounts } from "@/lib/accounts";
import { currentActor } from "@/lib/web-auth";
import { TestProfilePicker } from "@/components/test-profile-picker";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await currentActor()) redirect("/");
  const { passwordChanged } = await searchParams;
  const showDevLogin = devLauncherAllowed(await headers());
  return <main className="login-screen">
    <div className="login-panel">
      <Brand />
      <h1>Sign in to Workshape</h1>
      {passwordChanged === "1" && <p className="notice success" role="status">Password changed. Sign in with your new password.</p>}
      {!hasAccounts() && !showDevLogin && <p className="notice">No accounts exist yet. An administrator must create the first HR function owner with <code>npm run account -- add</code> on the server. See the setup steps in the README.</p>}
      <SignIn />
      {showDevLogin && <section className="dev-login" aria-labelledby="dev-login-heading">
        <h2 id="dev-login-heading">Try a test profile</h2>
        <p className="muted">Explore a role, then switch from your sidebar avatar.</p>
        <TestProfilePicker action={loginAsDevProfile} profiles={devProfiles} submitLabel="Continue as test profile" />
      </section>}
    </div>
  </main>;
}
