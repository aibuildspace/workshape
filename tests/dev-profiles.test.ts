import { test } from "node:test";
import { strict as assert } from "node:assert";
import { activeDevProfile, devLauncherAllowed, devProfile } from "../src/lib/dev-profiles";
import { accountById, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";

process.env.WORKSHAPE_DB = ":memory:";

test("development profiles are synthetic, stable, and have a synthetic manager", () => {
  const real = createAccount({ name: "Real owner", email: "owner@example.com", role: "function_owner", password: "A secure test password" });
  const admin = devProfile("admin");
  assert.notEqual(admin.id, real);
  assert.equal(activeDevProfile(accountById(real)!), undefined);
  assert.equal(activeDevProfile(admin)?.key, "admin");
  assert.equal(admin.role, "function_owner");
  assert.equal(admin.name, "Admin");
  db().prepare("UPDATE users SET name = 'Alex Example' WHERE id = ?").run(admin.id);
  assert.equal(devProfile("admin").name, "Admin");
  assert.equal(devProfile("admin").id, admin.id);
  assert.equal(devProfile("employee").manager_id, devProfile("manager").id);
  assert.throws(() => devProfile("unknown"));
});

test("launcher requires development, explicit enablement, local host, and no proxy or public URL", () => {
  const old = { ...process.env };
  try {
    Object.assign(process.env, { NODE_ENV: "development" });
    process.env.WORKSHAPE_DEV_LAUNCHER = "1";
    delete process.env.WORKSHAPE_PUBLIC_URL;
    assert.equal(devLauncherAllowed(new Headers({ host: "127.0.0.1:3000" })), true);
    assert.equal(devLauncherAllowed(new Headers({ host: "example.com" })), false);
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000", "x-forwarded-for": "1.2.3.4" })), false);
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000", "x-forwarded-host": "example.com" })), false);
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000", forwarded: "for=192.0.2.1;host=localhost:3000" })), false);
    process.env.WORKSHAPE_DEV_LAUNCHER = "0";
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000" })), false);
    process.env.WORKSHAPE_DEV_LAUNCHER = "1";
    process.env.WORKSHAPE_PUBLIC_URL = "https://example.com";
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000" })), false);
    delete process.env.WORKSHAPE_PUBLIC_URL;
    Object.assign(process.env, { NODE_ENV: "production" });
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000" })), false);
  } finally { process.env = old; }
});

test("a development profile cannot resolve a registry account whose role changed", () => {
  const admin = devProfile("admin");
  try {
    db().prepare("UPDATE users SET role = 'employee' WHERE id = ?").run(admin.id);
    assert.throws(() => devProfile("admin"), /unavailable/);
  } finally {
    db().prepare("UPDATE users SET role = 'function_owner' WHERE id = ?").run(admin.id);
  }
});
