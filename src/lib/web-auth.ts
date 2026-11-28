import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { actorForSession } from "./accounts";
import { impersonatedActor, testProfilesEnabled } from "./test-profiles";

export const sessionCookie = "workshape_session";
export const testProfileCookie = "workshape_test_profile";

export async function currentWebSession() {
  const jar = await cookies();
  const token = jar.get(sessionCookie)?.value;
  if (!token) return;
  const signedIn = actorForSession(token);
  if (!signedIn) return;
  const canUseTestProfiles = signedIn.role === "function_owner" && testProfilesEnabled(await headers());
  const profileCookie = jar.get(testProfileCookie)?.value;
  const profile = canUseTestProfiles && profileCookie ? impersonatedActor(signedIn, token, profileCookie) : undefined;
  return { signedIn, actor: profile ?? signedIn, canUseTestProfiles, impersonating: Boolean(profile), token };
}

export async function currentActor() {
  return (await currentWebSession())?.actor;
}

export async function requireActor() {
  const actor = await currentActor();
  if (!actor) redirect("/login");
  return actor;
}
