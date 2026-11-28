import { test } from "node:test";
import { strict as assert } from "node:assert";
import { devLauncherAllowed, devProfile } from "../src/lib/dev-profiles";
import { createAccount } from "../src/lib/accounts";

process.env.WORKSHAPE_DB = ":memory:";

test("development profiles are synthetic, stable, and have a synthetic manager", () => {
  const real = createAccount({ name: "Real owner", email: "owner@example.com", role: "function_owner", password: "A secure test password" });
  const admin = devProfile("admin");
  assert.notEqual(admin.id, real);
  assert.equal(admin.role, "function_owner");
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
    process.env.WORKSHAPE_PUBLIC_URL = "https://example.com";
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000" })), false);
    delete process.env.WORKSHAPE_PUBLIC_URL;
    Object.assign(process.env, { NODE_ENV: "production" });
    assert.equal(devLauncherAllowed(new Headers({ host: "localhost:3000" })), false);
  } finally { process.env = old; }
});
