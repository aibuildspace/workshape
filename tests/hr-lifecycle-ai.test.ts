import assert from "node:assert/strict";
import test from "node:test";
import { traceTitle } from "../app/ai-activity/display";
import { traceFailureTarget } from "../app/ai-activity/trace-failure";
import { displaySpans } from "../app/ai-activity/trace-hierarchy";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { getAiActivity, listAiActivities } from "../src/lib/ai-activity";
import { db } from "../src/lib/db";
import { lifecycleChecklistPromptVersion, suggestLifecycleChecklist } from "../src/lib/hr-lifecycle-ai";
import { lifecycleArrangements, lifecycleKinds, starterChecklists } from "../src/lib/hr-lifecycle-fields";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

test("AI checklists are reviewed proposals with bounded, distinct tasks and no employee data", async (t) => {
  const previousKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-checklist-provider-key";
  t.after(() => {
    if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previousKey;
  });
  const person = (name: string, role: "function_owner" | "hr" | "employee") => {
    const email = `${name}@checklist.invalid`;
    createAccount({ name, email, role, password: "Synthetic checklist password 2026" });
    return accountByEmail(email)!;
  };
  const owner = person("ChecklistOwner", "function_owner");
  const coordinator = person("ChecklistCoordinator", "hr");
  const member = person("ChecklistMember", "employee");
  const department = createDomain(owner, "Checklist department");
  approveWorkspaceTemplate(owner, {
    templateId: "employee-lifecycle", domainId: department.id, newDomainName: "", proposalId: null,
  });
  setDomainMember(owner, department.id, coordinator.id, "admin");
  setDomainMember(owner, department.id, member.id, "user");
  let tasks: unknown = starterChecklists.onboarding;
  let body = "";
  const provider = t.mock.method(globalThis, "fetch", async (_url: unknown, request: RequestInit) => {
    body = String(request.body);
    return Response.json({ id: "synthetic_response", created_at: 1, model: "synthetic-checklist-model", status: "completed",
      output: [{ id: "synthetic_message", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ tasks }), annotations: [] }] }],
      usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } });
  });
  const suggest = (input: unknown = { kind: "onboarding", arrangement: "remote" }) =>
    suggestLifecycleChecklist(coordinator, department.id, input, AbortSignal.timeout(2_000));
  const latest = () => {
    const trace = listAiActivities(coordinator).rows[0];
    assert.ok(trace);
    return getAiActivity(coordinator, trace.id)!;
  };
  for (const kind of lifecycleKinds) for (const arrangement of Object.keys(lifecycleArrangements)) {
    tasks = starterChecklists[kind];
    assert.deepEqual(await suggest({ kind, arrangement }), { tasks });
    assert.match(body, new RegExp(arrangement));
    assert.match(body, new RegExp(kind));
    assert.match(body, /Keep the purpose of every starter task covered/);
    assert.match(body, /Standard means the location is unspecified/);
    assert.match(body, /Do not invent mandatory training/);
    assert.match(body, /including credential confirmation/);
    for (const sensitive of [owner.id, coordinator.id, member.id, owner.email, coordinator.name, department.name])
      assert.equal(body.includes(sensitive), false);
    assert.equal(latest().status, "succeeded");
    assert.equal(latest().promptVersion, lifecycleChecklistPromptVersion);
    assert.equal(traceTitle(latest()), "HR checklist");
    assert.equal(traceTitle({ ...latest(), promptVersion: null }), "Resource setup");
    assert.ok(latest().spans.some(({ kind, status }) => kind === "check_draft" && status === "succeeded"));
  }
  await assert.rejects(suggestLifecycleChecklist(member, department.id, { kind: "onboarding", arrangement: "standard" },
    AbortSignal.timeout(2_000)), /unavailable/);
  const calls = provider.mock.callCount();
  for (const input of [{ kind: "promotion", arrangement: "remote" }, { kind: "onboarding", arrangement: "remote", employeeId: member.id }])
    await assert.rejects(suggest(input), /transition type/);
  assert.equal(provider.mock.callCount(), calls);

  for (const invalid of [
    starterChecklists.onboarding.slice(0, 1),
    Array.from({ length: 9 }, (_, index) => ({ title: `Task ${index}`, offset: index })),
    [...starterChecklists.onboarding.slice(0, 3), { title: "  CONFIRM   start date and first-day contact  ", offset: 0 }],
    [...starterChecklists.onboarding.slice(0, 3), { title: "Invalid offset", offset: 366 }],
    [...starterChecklists.onboarding.slice(0, 3), { title: "Fractional offset", offset: 0.5 }],
  ]) {
    tasks = invalid;
    await assert.rejects(suggest());
    assert.equal(latest().status, "failed");
    assert.equal(latest().errorCategory, "validation");
  }
  assert.ok(latest().spans.some(({ kind, status }) => kind === "validate_output" && status === "failed"));
  provider.mock.mockImplementation(async () => { throw new Error("synthetic provider failure"); });
  await assert.rejects(suggest());
  assert.equal(latest().status, "failed");
  assert.equal(latest().errorCategory, "provider");
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(suggest(), /not configured/);
  process.env.OPENAI_API_KEY = "synthetic-checklist-provider-key";
  provider.mock.mockImplementation(async () => {
    setDomainMember(owner, department.id, coordinator.id, null);
    return Response.json({ id: "revoked_response", created_at: 1, model: "synthetic-checklist-model", status: "completed",
      output: [{ id: "revoked_message", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ tasks: starterChecklists.onboarding }), annotations: [] }] }] });
  });
  await assert.rejects(suggest(), /unavailable/);
  const revoked = latest();
  assert.equal(revoked.status, "failed");
  assert.ok(revoked.spans.some(({ kind, status }) => kind === "check_draft" && status === "failed"));
  assert.equal(traceFailureTarget(displaySpans(revoked), revoked.errorCategory)?.kind, "check_draft");
  assert.equal(Number(db().prepare("SELECT COUNT(*) AS count FROM hr_lifecycle_plans").get()!.count), 0);
  assert.equal(Number(db().prepare("SELECT COUNT(*) AS count FROM hr_lifecycle_tasks").get()!.count), 0);
  const traces = JSON.stringify(db().prepare("SELECT * FROM ai_activities").all());
  assert.doesNotMatch(traces, /synthetic-checklist-provider-key|first-day contact|starter|synthetic provider failure/);
});
