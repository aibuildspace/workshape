import { randomBytes, randomUUID } from "node:crypto";
import { createAccount, accountById, type Actor, type Role } from "./accounts";
import { db, transaction } from "./db";

export const devProfiles = [
  { key: "admin", name: "Admin", role: "function_owner", label: "Admin (HR function owner)" },
  { key: "hr", name: "Harper Example", role: "hr", label: "HR reviewer" },
  { key: "manager", name: "Morgan Example", role: "manager", label: "Manager" },
  { key: "employee", name: "Emery Example", role: "employee", label: "Employee" },
] as const satisfies readonly { key: string; name: string; role: Role; label: string }[];

export function devLauncherAllowed(headers: Headers, env = process.env) {
  return env.NODE_ENV === "development" && env.WORKSHAPE_DEV_LAUNCHER === "1" &&
    !env.WORKSHAPE_PUBLIC_URL && !headers.get("forwarded") &&
    /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(headers.get("host") ?? "") &&
    (!headers.get("x-forwarded-host") || headers.get("x-forwarded-host") === headers.get("host")) &&
    /^(::ffff:)?127\.0\.0\.1$|^::1$/.test(headers.get("x-forwarded-for") ?? "127.0.0.1");
}

export function activeDevProfile(actor: Actor) {
  if (!db().prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'dev_profiles'").get()) return;
  const row = db().prepare("SELECT profile_key FROM dev_profiles WHERE user_id = ?").get(actor.id) as { profile_key: string } | undefined;
  return devProfiles.find((profile) => profile.key === row?.profile_key && profile.role === actor.role);
}

export function devProfile(key: string) {
  if (!devProfiles.some((profile) => profile.key === key)) throw new Error("Unknown development profile.");
  return transaction(() => {
    db().exec("CREATE TABLE IF NOT EXISTS dev_profiles (profile_key TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id))");
    for (const profile of devProfiles) {
      const existing = db().prepare("SELECT user_id FROM dev_profiles WHERE profile_key = ?").get(profile.key) as { user_id: string } | undefined;
      if (existing) {
        if (profile.key === "admin") {
          db().prepare("UPDATE users SET name = ? WHERE id = ? AND role = ? AND name = 'Alex Example'")
            .run(profile.name, existing.user_id, profile.role);
        }
        continue;
      }
      const manager = db().prepare("SELECT user_id FROM dev_profiles WHERE profile_key = 'manager'").get() as { user_id: string } | undefined;
      const id = createAccount({ name: profile.name, role: profile.role, email: `${randomUUID()}@example.invalid`,
        password: randomBytes(32).toString("base64url"),
        managerEmail: profile.key === "employee" && manager ? accountById(manager.user_id)?.email : undefined });
      db().prepare("INSERT INTO dev_profiles VALUES (?, ?)").run(profile.key, id);
    }
    const row = db().prepare("SELECT user_id FROM dev_profiles WHERE profile_key = ?").get(key) as { user_id: string };
    const actor = accountById(row.user_id);
    if (!actor || !activeDevProfile(actor)) throw new Error("Development profile unavailable.");
    return actor;
  });
}
