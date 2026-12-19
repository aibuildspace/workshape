import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { db } from "../src/lib/db";

test("upgrading HRIS keeps prior rules, calendar dates, decisions and version links", () => {
  const directory = mkdtempSync(join(tmpdir(),"workshape-policy-upgrade-"));
  process.env.WORKSHAPE_DB = join(directory,"synthetic.sqlite");
  try {
    const old = new DatabaseSync(process.env.WORKSHAPE_DB);
    old.exec(`CREATE TABLE hr_policies (
      id INTEGER PRIMARY KEY, domain_id TEXT NOT NULL, region TEXT NOT NULL, effective TEXT NOT NULL,
      rules TEXT NOT NULL CHECK(json_valid(rules)), base_id INTEGER REFERENCES hr_policies(id),
      proposed_by TEXT NOT NULL, proposed_at TEXT NOT NULL, state TEXT NOT NULL, reviewed_by TEXT, reviewed_at TEXT
    )`);
    const rules = {currency:"GBP",annual:5.6,personal:1,contribution:4,loading:0,holidayRate:1.5,cap:20,
      source:"https://example.invalid",published:null,evidence:"Example",holidays:[{day:"2026-01-01",name:"New Year"}]};
    const insert = old.prepare("INSERT INTO hr_policies VALUES (?,'people','GB-ENG','2026-01-01',?,?,'hr','2025-12-01',?,? ,?)");
    insert.run(5,JSON.stringify(rules),null,"approved","owner","2025-12-02");
    insert.run(6,JSON.stringify({...rules,holidays:[],cap:null}),5,"pending",null,null);
    old.close();
    const database = db();
    const policy = database.prepare(`SELECT p.state,p.reviewed_by,p.base_id,r.annual,r.holiday_rate,r.cap,r.evidence
      FROM hr_policies p JOIN hr_policy_rules r ON r.policy_id=p.id WHERE p.id=?`);
    assert.deepEqual({...policy.get(5)},{state:"approved",reviewed_by:"owner",base_id:null,annual:5.6,holiday_rate:1.5,cap:20,evidence:"Example"});
    assert.deepEqual({...policy.get(6)},{state:"pending",reviewed_by:null,base_id:5,annual:5.6,holiday_rate:1.5,cap:null,evidence:"Example"});
    assert.deepEqual(database.prepare("SELECT * FROM hr_policy_holidays").all().map(row=>({...row})),[{policy_id:5,...rules.holidays[0]}]);
    assert.equal(database.prepare("PRAGMA foreign_key_check").get(),undefined);
    database.close();
  } finally {
    rmSync(directory,{recursive:true,force:true});
  }
});
