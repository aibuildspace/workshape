import { redirect } from "next/navigation";
import { PasswordForm } from "@/components/password-form";
import { Shell } from "@/components/shell";
import { displayAccountEmail } from "@/lib/account-display";
import { roleLabel } from "@/lib/accounts";
import { currentWebSession } from "@/lib/web-auth";

export default async function AccountPage() {
  const session = await currentWebSession();
  if (!session) redirect("/login");
  if (session.impersonating) redirect("/");
  const { actor } = session;
  const email = displayAccountEmail(actor.email);
  return <Shell actor={actor} section="account">
    <header className="workspace-heading"><h1>My account</h1></header>
    <section className="panel content-panel narrow-panel" aria-labelledby="account-details-title">
      <h2 id="account-details-title">Account details</h2>
      <dl className="answer-list">
        <div><dt>Name</dt><dd>{actor.name}</dd></div>
        {email && <div><dt>Email</dt><dd>{email}</dd></div>}
        <div><dt>Role</dt><dd>{roleLabel[actor.role]}</dd></div>
      </dl>
    </section>
    <section className="panel content-panel narrow-panel" aria-labelledby="change-password-title">
      <h2 id="change-password-title">Change password</h2>
      <PasswordForm />
    </section>
  </Shell>;
}
