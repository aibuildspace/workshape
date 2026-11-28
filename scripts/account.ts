import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { accountByEmail, createAccount, issueMcpToken, resetPassword, roles } from "../src/lib/accounts";
import { transaction } from "../src/lib/db";
import { testProfiles } from "../src/lib/test-profiles";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string" },
    manager: { type: "string" },
    subject: { type: "string" },
  },
});

try {
  const [command] = positionals;
  const { email, name, role, manager, subject } = values;
  if (command === "setup-test") {
    if (process.env.WORKSHAPE_TEST_IMPERSONATION !== "1" || process.env.WORKSHAPE_PUBLIC_URL) {
      throw new Error("Enable local test impersonation and leave WORKSHAPE_PUBLIC_URL unset.");
    }
    const adminEmail = "admin@workshape.test";
    const adminPassword = (await Array.fromAsync(process.stdin)).join("").replace(/\r?\n$/, "");
    const created = transaction(() => {
      const admin = accountByEmail(adminEmail);
      if (admin && admin.role !== "function_owner") throw new Error("The test admin email is already in use.");
      if (!admin) createAccount({ email: adminEmail, name: "Local Admin", role: "function_owner", password: adminPassword });
      for (const profile of testProfiles) {
        const existing = accountByEmail(profile.email);
        if (existing && existing.role !== profile.role) throw new Error("A test profile email is already in use.");
        if (!existing) createAccount({ ...profile, password: randomBytes(32).toString("base64url"),
          managerEmail: profile.role === "employee" ? testProfiles[0].email : undefined });
      }
      return !admin;
    });
    console.log(created ? "Created local admin and test profiles." : "Local admin and test profiles are ready. The existing admin password was kept.");
  } else if (command === "add" && email && name && roles.some((item) => item === role)) {
    const password = (await Array.fromAsync(process.stdin)).join("").replace(/\r?\n$/, "");
    createAccount({ email, name, role: role as (typeof roles)[number], password, managerEmail: manager, oauthSubject: subject });
    console.log("Created " + email);
  } else if (command === "set-password" && email) {
    const password = (await Array.fromAsync(process.stdin)).join("").replace(/\r?\n$/, "");
    resetPassword(email, password);
    console.log("Password updated for " + email + "; existing sessions and local MCP tokens revoked.");
  } else if (command === "token" && email) {
    const user = accountByEmail(email);
    if (!user) throw new Error("Account not found.");
    console.log(issueMcpToken(user.id));
  } else {
    throw new Error("Use setup-test, add --email <email> --name <name> --role <role>, set-password --email <email>, or token --email <email>. Password commands read stdin.");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Account command failed.");
  process.exitCode = 1;
}
