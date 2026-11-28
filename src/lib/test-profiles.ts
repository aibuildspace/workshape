import { createHmac, timingSafeEqual } from "node:crypto";
import { accountByEmail, type Actor } from "./accounts";

export const testProfiles = [
  { key: "manager", email: "manager@workshape.test", name: "Test Manager", role: "manager" },
  { key: "hr", email: "hr@workshape.test", name: "Test HR Reviewer", role: "hr" },
  { key: "employee", email: "employee@workshape.test", name: "Test Employee", role: "employee" },
] as const;

const loopbackHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;
const loopbackAddress = /^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/i;

export function testProfilesEnabled(request: Pick<Headers, "get">, env = process.env) {
  const host = request.get("host");
  const forwardedHost = request.get("x-forwarded-host");
  const forwardedAddress = request.get("x-forwarded-for");
  return env.NODE_ENV === "development" && env.WORKSHAPE_TEST_IMPERSONATION === "1" &&
    !env.WORKSHAPE_PUBLIC_URL && Boolean(host && loopbackHost.test(host)) &&
    (!forwardedHost || forwardedHost === host) &&
    (!forwardedAddress || loopbackAddress.test(forwardedAddress)) && !request.get("forwarded");
}

export function testProfileActor(key: string) {
  const profile = testProfiles.find((item) => item.key === key);
  if (!profile) return;
  const actor = accountByEmail(profile.email);
  if (actor?.role === profile.role) return actor;
}

function signature(sessionToken: string, key: string) {
  return createHmac("sha256", sessionToken).update("workshape-test-profile:" + key).digest();
}

export function testProfileCookieValue(sessionToken: string, key: string) {
  return key + "." + signature(sessionToken, key).toString("base64url");
}

export function impersonatedActor(owner: Actor, sessionToken: string, value: string) {
  if (owner.role !== "function_owner") return;
  const match = /^(manager|hr|employee)\.([\w-]{43})$/.exec(value);
  if (!match) return;
  const [, key, mac] = match;
  if (!timingSafeEqual(signature(sessionToken, key), Buffer.from(mac, "base64url"))) return;
  return testProfileActor(key);
}
