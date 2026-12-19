import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { accountByEmail } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { caseDetail, decideCase, listCases, requestStatus } from "../src/lib/workflow";

test("upgrading existing cases preserves participants, foreign keys, clarifications and versioned answers", () => {
  const directory = mkdtempSync(join(tmpdir(), "workshape-service-upgrade-"));
  process.env.WORKSHAPE_DB = join(directory, "synthetic.sqlite");
  try {
    const seed = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
      import { randomUUID } from "node:crypto";
      import { db } from "./src/lib/db.ts";
      import { createAccount, accountByEmail } from "./src/lib/accounts.ts";
      import { saveDefinition, submitRequest, caseDetail, decideCase } from "./src/lib/workflow.ts";
      const database = db();
      function user(role, managerEmail) {
        const email = role + "@migration.invalid";
        createAccount({ email, name: role, role, managerEmail, password: "Synthetic migration password" });
        return accountByEmail(email);
      }
      const owner = user("function_owner"), manager = user("manager"), staff = user("employee", manager.email);
      const saved = saveDefinition(owner, { id: null, revision: 0, ownerId: owner.id, hrReviewerId: "", questions: [],
        draft: { name: "Legacy process", purpose: "Test upgrade", escalation: null,
        fields: [{ key: "details", type: "text", label: "Details", required: true, options: [] }] } }, true);
      const ticket = submitRequest(staff, { processId: saved.id, version: 1, requestKey: randomUUID(), answers: { details: "Original answer" } });
      decideCase(manager, ticket.id, caseDetail(manager, ticket.id).events[0].id, "request_information", "Confirm?", undefined, "confirm_answer");
      database.exec("PRAGMA foreign_keys = OFF; CREATE TABLE legacy_cases (" +
        "id TEXT PRIMARY KEY, process_id TEXT NOT NULL, version INTEGER NOT NULL, requester_id TEXT NOT NULL REFERENCES users(id)," +
        "manager_id TEXT NOT NULL REFERENCES users(id), hr_reviewer_id TEXT REFERENCES users(id), answers TEXT NOT NULL," +
        "status TEXT NOT NULL CHECK(status IN ('manager_review','hr_review','needs_information','approved','declined'))," +
        "resume_status TEXT CHECK(resume_status IN ('manager_review','hr_review')), assigned_id TEXT REFERENCES users(id)," +
        "idempotency_key TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(requester_id,idempotency_key)," +
        "FOREIGN KEY(process_id,version) REFERENCES process_versions(process_id,version));" +
        "INSERT INTO legacy_cases SELECT id, process_id, version, requester_id, manager_id, hr_reviewer_id, answers," +
        "status, resume_status, assigned_id, idempotency_key, created_at, updated_at FROM cases;" +
        "DROP TABLE cases; ALTER TABLE legacy_cases RENAME TO cases; PRAGMA foreign_keys = ON;");
      database.close();
    `], { encoding: "utf8" });
    assert.equal(seed.status, 0, seed.stderr);
    const database = db();
    assert.equal(database.prepare("PRAGMA foreign_keys").get()!.foreign_keys, 1);
    assert.equal(database.prepare("PRAGMA foreign_key_check").get(), undefined);
    assert.equal(database.prepare("SELECT count(*) AS n FROM notifications").get()!.n, 2);
    const employee = accountByEmail("employee@migration.invalid")!, manager = accountByEmail("manager@migration.invalid")!;
    const { id } = listCases(employee)[0];
    const item = caseDetail(employee, id);
    assert.equal(item.answers.details, "Original answer");
    assert.equal(item.version, 1);
    assert.ok(item.canRespond);
    assert.equal(item.events[1].note, "Confirm?");
    decideCase(employee, id, item.events[1].id, "respond", "Confirmed", item.answers);
    assert.equal(requestStatus(manager, id).status, "manager_review");
    decideCase(manager, id, caseDetail(manager, id).events.at(-1)!.id, "approve", "");
    assert.equal(requestStatus(employee, id).status, "approved");
    database.close();
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
