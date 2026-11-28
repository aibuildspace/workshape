import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount, createSession } from "../src/lib/accounts";
import { impersonatedActor, testProfileCookieValue, testProfiles, testProfilesEnabled } from "../src/lib/test-profiles";

process.env.WORKSHAPE_DB = ":memory:";

test("test profiles require explicit opt-in on a loopback development request", () => {
  const env = { NODE_ENV: "development", WORKSHAPE_TEST_IMPERSONATION: "1" } as const;
  const local = { host: "127.0.0.1:3000" };
  assert.equal(testProfilesEnabled(new Headers({ ...local, "x-forwarded-for": "::1" }), env), true);
  assert.equal(testProfilesEnabled(new Headers(local), { ...env, NODE_ENV: "production" }), false);
  assert.equal(testProfilesEnabled(new Headers(local), { ...env, WORKSHAPE_TEST_IMPERSONATION: "0" }), false);
  assert.equal(testProfilesEnabled(new Headers(local), { ...env, WORKSHAPE_PUBLIC_URL: "https://example.test" }), false);
  assert.equal(testProfilesEnabled(new Headers({ host: "example.test" }), env), false);
  assert.equal(testProfilesEnabled(new Headers({ ...local, "x-forwarded-host": "example.test" }), env), false);
  assert.equal(testProfilesEnabled(new Headers({ ...local, "x-forwarded-for": "192.0.2.1" }), env), false);
});

test("a profile cookie is bound to its owner session and limited to synthetic accounts", () => {
  const password = "A test-only long password";
  createAccount({ email: "owner@example.test", name: "Owner", role: "function_owner", password });
  const owner = accountByEmail("owner@example.test")!;
  const employee = testProfiles.find(({ key }) => key === "employee")!;
  createAccount({ ...employee, password });
  const actor = accountByEmail(employee.email)!;
  const session = createSession(owner.id);
  const value = testProfileCookieValue(session, employee.key);

  assert.equal(impersonatedActor(owner, session, value)?.id, actor.id);
  assert.equal(impersonatedActor(owner, createSession(owner.id), value), undefined);
  assert.equal(impersonatedActor(actor, session, value), undefined);
  assert.equal(impersonatedActor(owner, session, value.replace("employee.", "manager.")), undefined);
  assert.equal(impersonatedActor(owner, session, testProfileCookieValue(session, owner.id)), undefined);
  assert.equal(impersonatedActor(owner, session, testProfileCookieValue(session, "hr")), undefined);
});
