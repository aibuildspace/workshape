import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { aiActivityKinds } from "./ai-activity-types";
import { toolManifests } from "./tool-manifests";

let connection: DatabaseSync | undefined;

const aiTraceColumns = {
  started_at: "TEXT",
  model_calls: "TEXT CHECK (model_calls IS NULL OR json_valid(model_calls))",
  trace_spans: "TEXT CHECK (trace_spans IS NULL OR json_valid(trace_spans))",
  chat_turn: "INTEGER CHECK (chat_turn IS NULL OR chat_turn > 0)",
  chat_turn_id: "TEXT",
  chat_checks: "TEXT CHECK (chat_checks IS NULL OR json_valid(chat_checks))",
  review_criteria: "TEXT CHECK (review_criteria IS NULL OR json_valid(review_criteria))",
  prompt_pilot_event_id: "TEXT REFERENCES ai_chat_prompt_pilot_events(id)",
} as const;

const createAiActivities = `CREATE TABLE IF NOT EXISTS ai_activities (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN (${Object.keys(aiActivityKinds).map((kind) => `'${kind}'`).join(", ")})),
  resource_id TEXT,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('succeeded', 'failed')),
  duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
  error_category TEXT CHECK (error_category IN ('provider', 'validation', 'other')),
  review_score INTEGER CHECK (review_score BETWEEN 1 AND 5),
  review_outcome TEXT CHECK (review_outcome IN ('used', 'not_used')),
  review_reason TEXT CHECK (review_reason IN ('accuracy', 'completeness', 'relevance', 'clarity', 'other')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  prompt_version TEXT,
  guidance_reason TEXT CHECK (guidance_reason IN ('accuracy', 'completeness', 'relevance', 'clarity')),
  draft_check TEXT CHECK (draft_check IN ('passed', 'questions', 'invalid')),
  ${Object.entries(aiTraceColumns).map(([name, definition]) => `${name} ${definition}`).join(",\n  ")}
)`;

function migrateAiActivities(database: DatabaseSync) {
  const columns = () => new Set((database.prepare("PRAGMA table_info(ai_activities)").all() as { name: string }[])
    .map(({ name }) => name));
  const existing = columns();
  if (existing.has("prompt_version") && Object.keys(aiTraceColumns).every((name) => existing.has(name))) return;
  database.exec("BEGIN IMMEDIATE");
  try {
    const current = columns();
    if (!current.has("prompt_version")) {
      database.exec(`ALTER TABLE ai_activities RENAME TO legacy_ai_activities;
        ${createAiActivities};
        INSERT INTO ai_activities (id, actor_id, kind, resource_id, model, status, duration_ms, error_category,
          review_score, review_outcome, review_reason, created_at, reviewed_at)
        SELECT id, actor_id, kind, resource_id, model, status, duration_ms, error_category,
          review_score, review_outcome, review_reason, created_at, reviewed_at
        FROM legacy_ai_activities ORDER BY rowid;
        DROP TABLE legacy_ai_activities;
        CREATE INDEX ai_activities_actor ON ai_activities(actor_id, created_at DESC);`);
    } else {
      for (const [name, definition] of Object.entries(aiTraceColumns)) {
        if (!current.has(name)) database.exec(`ALTER TABLE ai_activities ADD COLUMN ${name} ${definition}`);
      }
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

const aiProviderTables = {
  ai_provider_settings: `CREATE TABLE IF NOT EXISTS ai_provider_settings (
    provider TEXT PRIMARY KEY CHECK (provider IN ('openai', 'jev')),
    encrypted_key TEXT NOT NULL,
    key_hint TEXT NOT NULL,
    updated_by TEXT NOT NULL REFERENCES users(id),
    updated_at TEXT NOT NULL
  )`,
  ai_provider_events: `CREATE TABLE IF NOT EXISTS ai_provider_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT NOT NULL CHECK (provider IN ('openai', 'jev')),
    actor_id TEXT NOT NULL REFERENCES users(id),
    action TEXT NOT NULL CHECK (action IN ('saved', 'replaced')),
    created_at TEXT NOT NULL
  )`,
} as const;

function migrateAiProviders(database: DatabaseSync) {
  const definition = database.prepare("SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = ?");
  const outdated = (table: string) => !(definition.get(table) as { sql: string }).sql.includes("'jev'");
  if (!Object.keys(aiProviderTables).some(outdated)) return;
  database.exec("BEGIN IMMEDIATE");
  try {
    for (const [table, create] of Object.entries(aiProviderTables)) {
      if (!outdated(table)) continue;
      database.exec(`ALTER TABLE ${table} RENAME TO legacy_${table};
        ${create};
        INSERT INTO ${table} SELECT * FROM legacy_${table};
        DROP TABLE legacy_${table};`);
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

export function db() {
  if (connection) return connection;
  const location = process.env.WORKSHAPE_DB || "data/workshape.sqlite";
  if (location !== ":memory:") {
    mkdirSync(dirname(resolve(/* turbopackIgnore: true */ location)), { recursive: true, mode: 0o700 });
  }
  const database = new DatabaseSync(location);
  database.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('employee', 'manager', 'hr', 'function_owner')),
      manager_id TEXT REFERENCES users(id),
      password_hash TEXT NOT NULL,
      oauth_subject TEXT UNIQUE
    );
    CREATE TABLE IF NOT EXISTS domains (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL COLLATE NOCASE UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      settings_revision INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dbt_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      yaml TEXT NOT NULL, revision INTEGER NOT NULL,
      updated_by TEXT NOT NULL REFERENCES users(id), updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dbt_config_versions (
      revision INTEGER PRIMARY KEY, yaml TEXT NOT NULL,
      saved_by TEXT NOT NULL REFERENCES users(id), saved_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dbt_config_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id), passed INTEGER NOT NULL,
      report TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dbt_build_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, revision INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK (status IN ('passed', 'failed', 'unavailable', 'blocked')),
      results TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS dbt_table_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, model_name TEXT NOT NULL, row_id TEXT NOT NULL,
      column_name TEXT, action TEXT NOT NULL CHECK (action IN ('created', 'updated')),
      actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS domain_memberships (
      domain_id TEXT NOT NULL REFERENCES domains(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
      can_organize_apps INTEGER NOT NULL DEFAULT 0 CHECK (can_organize_apps IN (0, 1)),
      assigned_by TEXT NOT NULL REFERENCES users(id),
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (domain_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS domain_memberships_user ON domain_memberships(user_id, domain_id);
    CREATE TABLE IF NOT EXISTS objects (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tools (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tool_object_links (
      tool_id TEXT NOT NULL REFERENCES tools(id),
      object_id TEXT NOT NULL REFERENCES objects(id),
      PRIMARY KEY (tool_id, object_id)
    );
    CREATE TABLE IF NOT EXISTS module_tools (
      domain_id TEXT NOT NULL REFERENCES domains(id),
      tool_id TEXT NOT NULL REFERENCES tools(id),
      added_by TEXT NOT NULL REFERENCES users(id),
      added_at TEXT NOT NULL,
      PRIMARY KEY (domain_id, tool_id)
    );
    CREATE TABLE IF NOT EXISTS module_objects (
      domain_id TEXT NOT NULL REFERENCES domains(id),
      object_id TEXT NOT NULL REFERENCES objects(id),
      added_by TEXT NOT NULL REFERENCES users(id),
      added_at TEXT NOT NULL,
      PRIMARY KEY (domain_id, object_id)
    );
    CREATE TABLE IF NOT EXISTS module_tool_object_links (
      domain_id TEXT NOT NULL, tool_id TEXT NOT NULL, object_id TEXT NOT NULL,
      added_by TEXT NOT NULL REFERENCES users(id), added_at TEXT NOT NULL,
      PRIMARY KEY (domain_id, tool_id, object_id),
      FOREIGN KEY (domain_id, tool_id) REFERENCES module_tools(domain_id, tool_id) ON DELETE CASCADE,
      FOREIGN KEY (domain_id, object_id) REFERENCES module_objects(domain_id, object_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS setup_proposals (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      template_id TEXT NOT NULL,
      suggested_domain_id TEXT REFERENCES domains(id),
      suggested_domain_name TEXT,
      reason TEXT NOT NULL,
      question TEXT NOT NULL,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      applied_domain_id TEXT REFERENCES domains(id)
    );
    CREATE TABLE IF NOT EXISTS setup_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      template_id TEXT NOT NULL,
      domain_id TEXT NOT NULL REFERENCES domains(id),
      approved_by TEXT NOT NULL REFERENCES users(id),
      proposal_id TEXT REFERENCES setup_proposals(id),
      created_at TEXT NOT NULL,
      operation TEXT NOT NULL DEFAULT 'added' CHECK(operation IN ('added', 'removed'))
    );
    CREATE TABLE IF NOT EXISTS agent_definitions (
      id TEXT PRIMARY KEY,
      domain_id TEXT NOT NULL REFERENCES domains(id),
      template_id TEXT NOT NULL,
      source_tools TEXT NOT NULL DEFAULT '["document","spreadsheet"]',
      name TEXT NOT NULL,
      instructions TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'active')),
      revision INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS agent_definitions_domain ON agent_definitions(domain_id, updated_at);
    CREATE TABLE IF NOT EXISTS agent_object_links (
      agent_id TEXT NOT NULL REFERENCES agent_definitions(id) ON DELETE CASCADE,
      object_id TEXT NOT NULL REFERENCES objects(id),
      role TEXT NOT NULL CHECK (role IN ('input', 'output', 'reference')),
      required INTEGER NOT NULL DEFAULT 0 CHECK (required IN (0, 1)),
      added_by TEXT NOT NULL REFERENCES users(id), added_at TEXT NOT NULL,
      PRIMARY KEY (agent_id, object_id)
    );
    CREATE TABLE IF NOT EXISTS agent_tool_links (
      agent_id TEXT NOT NULL REFERENCES agent_definitions(id) ON DELETE CASCADE,
      tool_id TEXT NOT NULL REFERENCES tools(id),
      added_by TEXT NOT NULL REFERENCES users(id), added_at TEXT NOT NULL,
      PRIMARY KEY (agent_id, tool_id)
    );
    CREATE TABLE IF NOT EXISTS resource_link_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      domain_id TEXT NOT NULL REFERENCES domains(id), actor_id TEXT NOT NULL REFERENCES users(id),
      link_kind TEXT NOT NULL CHECK (link_kind IN ('tool_object', 'agent_object', 'agent_tool')),
      source_id TEXT NOT NULL, target_id TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('attached', 'detached')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS resource_link_events_scope ON resource_link_events(domain_id, id);
    CREATE TABLE IF NOT EXISTS team_actions (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id),
      title TEXT NOT NULL, details TEXT NOT NULL, assignee_id TEXT NOT NULL REFERENCES users(id),
      due_date TEXT, status TEXT NOT NULL CHECK (status IN ('open', 'done')),
      revision INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS team_actions_scope ON team_actions(domain_id, status, updated_at);
    CREATE TABLE IF NOT EXISTS team_action_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, action_id TEXT NOT NULL REFERENCES team_actions(id),
      actor_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK (kind IN ('created', 'assigned', 'completed', 'reopened')),
      note TEXT NOT NULL, assignee_id TEXT REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS team_action_events_action ON team_action_events(action_id, id);
    CREATE TABLE IF NOT EXISTS review_documents (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), title TEXT NOT NULL,
      current_version INTEGER NOT NULL, created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS review_documents_scope ON review_documents(domain_id, updated_at);
    CREATE TABLE IF NOT EXISTS review_document_versions (
      document_id TEXT NOT NULL REFERENCES review_documents(id), version INTEGER NOT NULL,
      filename TEXT NOT NULL, media_type TEXT NOT NULL, bytes BLOB NOT NULL, extracted_text TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'returned')),
      uploaded_by TEXT NOT NULL REFERENCES users(id), uploaded_at TEXT NOT NULL,
      reviewed_by TEXT REFERENCES users(id), reviewed_at TEXT, review_note TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (document_id, version)
    );
    CREATE TABLE IF NOT EXISTS review_document_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT NOT NULL, version INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY (document_id, version) REFERENCES review_document_versions(document_id, version)
    );
    CREATE INDEX IF NOT EXISTS review_document_comments_version ON review_document_comments(document_id, version, id);
    CREATE TABLE IF NOT EXISTS review_document_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT NOT NULL REFERENCES review_documents(id),
      actor_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL CHECK (kind IN ('updated', 'archived', 'restored')),
      previous_record TEXT NOT NULL, current_record TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS review_document_events_document ON review_document_events(document_id, id);
    CREATE TABLE IF NOT EXISTS review_document_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, document_id TEXT NOT NULL REFERENCES review_documents(id),
      actor_id TEXT NOT NULL REFERENCES users(id), version INTEGER NOT NULL,
      note TEXT NOT NULL, previous_review_due_date TEXT NOT NULL, next_review_due_date TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS review_document_checks_document ON review_document_checks(document_id, id);
    CREATE TABLE IF NOT EXISTS agent_sources (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES agent_definitions(id),
      domain_id TEXT NOT NULL REFERENCES domains(id),
      filename TEXT NOT NULL,
      media_type TEXT NOT NULL,
      bytes BLOB NOT NULL,
      extracted_text TEXT NOT NULL,
      source_structure TEXT,
      uploaded_by TEXT NOT NULL REFERENCES users(id),
      uploaded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS agent_sources_agent ON agent_sources(agent_id, uploaded_at);
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL REFERENCES agent_definitions(id),
      source_id TEXT NOT NULL REFERENCES agent_sources(id),
      proposal TEXT NOT NULL,
      origin TEXT NOT NULL CHECK (origin IN ('ai', 'manual')),
      skill_id TEXT,
      skill_version INTEGER,
      status TEXT NOT NULL CHECK (status IN ('proposed', 'approved')),
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      approved_by TEXT REFERENCES users(id),
      approved_at TEXT
    );
    CREATE TABLE IF NOT EXISTS agent_tool_runs (
      run_id TEXT NOT NULL REFERENCES agent_runs(id),
      tool_id TEXT NOT NULL REFERENCES tools(id),
      result_json TEXT NOT NULL,
      executed_by TEXT NOT NULL REFERENCES users(id),
      executed_at TEXT NOT NULL,
      PRIMARY KEY (run_id, tool_id)
    );
    CREATE TABLE IF NOT EXISTS agent_run_reviews (
      run_id TEXT PRIMARY KEY REFERENCES agent_runs(id),
      outcome TEXT NOT NULL CHECK (outcome IN ('returned', 'rejected')),
      reason TEXT NOT NULL,
      reviewed_by TEXT NOT NULL REFERENCES users(id),
      reviewed_at TEXT NOT NULL,
      addressed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS obligations (
      id TEXT PRIMARY KEY,
      domain_id TEXT NOT NULL REFERENCES domains(id),
      agent_id TEXT NOT NULL REFERENCES agent_definitions(id),
      source_id TEXT NOT NULL REFERENCES agent_sources(id),
      run_id TEXT NOT NULL REFERENCES agent_runs(id),
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      due_date TEXT,
      owner TEXT,
      evidence TEXT NOT NULL,
      approved_by TEXT NOT NULL REFERENCES users(id),
      approved_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS obligations_domain ON obligations(domain_id, approved_at);
    CREATE TABLE IF NOT EXISTS employee_profile_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id),
      changed_by TEXT NOT NULL REFERENCES users(id),
      previous_manager_id TEXT REFERENCES users(id),
      manager_id TEXT REFERENCES users(id),
      previous_job_title TEXT NOT NULL,
      job_title TEXT NOT NULL,
      previous_department TEXT NOT NULL,
      department TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS employee_profile_events_user ON employee_profile_events(user_id, id);
    CREATE TABLE IF NOT EXISTS directory_people (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      job_title TEXT NOT NULL DEFAULT '',
      department TEXT NOT NULL DEFAULT '',
      manager_id TEXT,
      is_manager INTEGER NOT NULL DEFAULT 0 CHECK (is_manager IN (0, 1)),
      revision INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived_at TEXT
    );
    CREATE INDEX IF NOT EXISTS directory_people_manager ON directory_people(manager_id, archived_at);
    CREATE TABLE IF NOT EXISTS directory_person_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_id TEXT NOT NULL REFERENCES directory_people(id),
      changed_by TEXT NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL CHECK (kind IN ('created', 'updated', 'archived', 'restored')),
      previous_record TEXT,
      current_record TEXT NOT NULL,
      changed_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS directory_person_events_person ON directory_person_events(person_id, id);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS mcp_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS processes (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id),
      draft TEXT NOT NULL,
      hr_reviewer_id TEXT REFERENCES users(id),
      questions TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      published_version INTEGER,
      published_revision INTEGER,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS app_template_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, process_id TEXT NOT NULL REFERENCES processes(id),
      actor_id TEXT NOT NULL REFERENCES users(id), action TEXT NOT NULL CHECK (action IN ('installed', 'uninstalled', 'reinstalled')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS app_template_events_process ON app_template_events(process_id, id);
    CREATE TABLE IF NOT EXISTS process_versions (
      process_id TEXT NOT NULL REFERENCES processes(id),
      version INTEGER NOT NULL,
      definition TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id),
      hr_reviewer_id TEXT REFERENCES users(id),
      published_by TEXT NOT NULL REFERENCES users(id),
      published_at TEXT NOT NULL,
      PRIMARY KEY (process_id, version)
    );
    CREATE TABLE IF NOT EXISTS process_links (
      source_id TEXT NOT NULL REFERENCES processes(id),
      target_id TEXT NOT NULL REFERENCES processes(id),
      created_by TEXT NOT NULL REFERENCES users(id),
      PRIMARY KEY (source_id, target_id),
      CHECK (source_id <> target_id)
    );
    CREATE TABLE IF NOT EXISTS department_process_maps (
      domain_id TEXT PRIMARY KEY REFERENCES domains(id),
      draft TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      approved_version INTEGER,
      approved_revision INTEGER,
      updated_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS department_process_map_versions (
      domain_id TEXT NOT NULL REFERENCES domains(id),
      version INTEGER NOT NULL,
      definition TEXT NOT NULL,
      approved_by TEXT NOT NULL REFERENCES users(id),
      approved_at TEXT NOT NULL,
      PRIMARY KEY (domain_id, version)
    );
    CREATE TABLE IF NOT EXISTS department_flow_maps (
      id TEXT PRIMARY KEY,
      domain_id TEXT NOT NULL REFERENCES domains(id),
      draft TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      approved_version INTEGER,
      approved_revision INTEGER,
      updated_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS department_flow_maps_domain ON department_flow_maps(domain_id, updated_at);
    CREATE TABLE IF NOT EXISTS department_flow_map_versions (
      map_id TEXT NOT NULL REFERENCES department_flow_maps(id),
      version INTEGER NOT NULL,
      definition TEXT NOT NULL,
      approved_by TEXT NOT NULL REFERENCES users(id),
      approved_at TEXT NOT NULL,
      PRIMARY KEY (map_id, version)
    );
    CREATE TABLE IF NOT EXISTS department_map_links (
      id TEXT PRIMARY KEY,
      source_map_id TEXT NOT NULL REFERENCES department_flow_maps(id) ON DELETE CASCADE,
      target_map_id TEXT NOT NULL REFERENCES department_flow_maps(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      updated_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL,
      UNIQUE (source_map_id, target_map_id),
      CHECK (source_map_id <> target_map_id)
    );
    CREATE INDEX IF NOT EXISTS department_map_links_target ON department_map_links(target_map_id);
    CREATE TABLE IF NOT EXISTS process_ownership_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      process_id TEXT NOT NULL REFERENCES processes(id),
      from_owner_id TEXT REFERENCES users(id),
      to_owner_id TEXT NOT NULL REFERENCES users(id),
      changed_by TEXT NOT NULL REFERENCES users(id),
      changed_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS process_question_resolutions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      process_id TEXT NOT NULL REFERENCES processes(id),
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      target_kind TEXT NOT NULL CHECK (target_kind IN ('process', 'routing', 'field')),
      target_key TEXT,
      target_label TEXT NOT NULL,
      resolved_by TEXT NOT NULL REFERENCES users(id),
      resolved_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS process_question_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      process_id TEXT NOT NULL REFERENCES processes(id),
      question_index INTEGER NOT NULL,
      question TEXT NOT NULL,
      assignee_id TEXT NOT NULL REFERENCES users(id),
      assigned_by TEXT NOT NULL REFERENCES users(id),
      assigned_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_by TEXT REFERENCES users(id),
      revoked_at TEXT,
      completed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS cases (
      id TEXT PRIMARY KEY,
      process_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      requester_id TEXT NOT NULL REFERENCES users(id),
      manager_id TEXT NOT NULL REFERENCES users(id),
      hr_reviewer_id TEXT REFERENCES users(id),
      answers TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('manager_review','hr_review','needs_information','approved','declined')),
      resume_status TEXT CHECK (resume_status IN ('manager_review','hr_review')),
      assigned_id TEXT REFERENCES users(id),
      idempotency_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (requester_id, idempotency_key),
      FOREIGN KEY (process_id, version) REFERENCES process_versions(process_id, version)
    );
    CREATE TABLE IF NOT EXISTS case_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id TEXT NOT NULL REFERENCES cases(id),
      actor_id TEXT NOT NULL REFERENCES users(id),
      kind TEXT NOT NULL,
      note TEXT NOT NULL,
      clarification_reason TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS case_answer_changes (
      event_id INTEGER PRIMARY KEY REFERENCES case_events(id),
      previous_answers TEXT NOT NULL,
      updated_answers TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS case_delegations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_id TEXT NOT NULL REFERENCES cases(id),
      step TEXT NOT NULL CHECK (step IN ('manager_review', 'hr_review')),
      delegator_id TEXT NOT NULL REFERENCES users(id),
      delegate_id TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      ended_at TEXT,
      end_kind TEXT CHECK (end_kind IN ('revoked', 'expired', 'decision', 'state_changed'))
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id),
      case_id TEXT NOT NULL REFERENCES cases(id),
      kind TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS cases_requester ON cases(requester_id);
    CREATE INDEX IF NOT EXISTS cases_assigned ON cases(assigned_id);
    CREATE INDEX IF NOT EXISTS case_events_case ON case_events(case_id, id);
    CREATE INDEX IF NOT EXISTS case_delegations_case ON case_delegations(case_id, id);
    CREATE UNIQUE INDEX IF NOT EXISTS case_delegation_open ON case_delegations(case_id) WHERE ended_at IS NULL;
    CREATE INDEX IF NOT EXISTS process_ownership_events_process ON process_ownership_events(process_id, id);
    CREATE INDEX IF NOT EXISTS process_question_resolutions_process ON process_question_resolutions(process_id, id);
    CREATE INDEX IF NOT EXISTS process_question_assignments_process ON process_question_assignments(process_id, question_index, id);
    CREATE INDEX IF NOT EXISTS process_question_assignments_assignee ON process_question_assignments(assignee_id, expires_at);
    CREATE UNIQUE INDEX IF NOT EXISTS process_question_assignment_open ON process_question_assignments(process_id, question_index)
      WHERE revoked_at IS NULL AND completed_at IS NULL;
    CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, read_at, id);
    CREATE TABLE IF NOT EXISTS finance_imports (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), filename TEXT NOT NULL,
      digest TEXT NOT NULL, row_count INTEGER NOT NULL, imported_by TEXT NOT NULL REFERENCES users(id),
      imported_at TEXT NOT NULL, UNIQUE(domain_id, digest)
    );
    CREATE TABLE IF NOT EXISTS tool_memberships (
      domain_id TEXT NOT NULL REFERENCES domains(id), tool_id TEXT NOT NULL REFERENCES tools(id), user_id TEXT NOT NULL REFERENCES users(id),
      role_key TEXT, revision INTEGER NOT NULL DEFAULT 1, assigned_by TEXT NOT NULL REFERENCES users(id), assigned_at TEXT NOT NULL,
      PRIMARY KEY(domain_id, tool_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS tool_membership_events (
      id INTEGER PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), tool_id TEXT NOT NULL REFERENCES tools(id),
      user_id TEXT NOT NULL REFERENCES users(id), role_key TEXT, actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recruitment_designs (
      domain_id TEXT PRIMARY KEY REFERENCES domains(id), draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
      revision INTEGER NOT NULL, published_json TEXT CHECK(published_json IS NULL OR json_valid(published_json)), published_revision INTEGER
    );
    CREATE TABLE IF NOT EXISTS recruitment_design_events (
      id INTEGER PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), revision INTEGER NOT NULL,
      definition_json TEXT NOT NULL CHECK(json_valid(definition_json)), published INTEGER NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, UNIQUE(domain_id, revision)
    );
    CREATE TABLE IF NOT EXISTS recruitment_roles (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), draft_json TEXT NOT NULL CHECK(json_valid(draft_json)),
      revision INTEGER NOT NULL DEFAULT 1, published_version INTEGER, accepting INTEGER NOT NULL DEFAULT 0,
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS recruitment_roles_department ON recruitment_roles(domain_id, accepting);
    CREATE TABLE IF NOT EXISTS recruitment_role_versions (
      role_id TEXT NOT NULL REFERENCES recruitment_roles(id), version INTEGER NOT NULL,
      definition_json TEXT NOT NULL CHECK(json_valid(definition_json)), published_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL, PRIMARY KEY(role_id, version)
    );
    CREATE TABLE IF NOT EXISTS recruitment_role_events (
      id INTEGER PRIMARY KEY, role_id TEXT NOT NULL REFERENCES recruitment_roles(id), action TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recruitment_candidates (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), role_id TEXT NOT NULL REFERENCES recruitment_roles(id),
      role_version INTEGER, name TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE, headline TEXT NOT NULL, location TEXT NOT NULL,
      summary TEXT NOT NULL, experience TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'new' CHECK(stage IN ('new','review','interview','offer','hired','closed')),
      source TEXT NOT NULL CHECK(source IN ('application','recruiter')), revision INTEGER NOT NULL DEFAULT 1,
      next_step TEXT NOT NULL DEFAULT '', next_date TEXT NOT NULL DEFAULT '', created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, input_hash TEXT NOT NULL, consent_at TEXT, UNIQUE(role_id, email)
    );
    CREATE INDEX IF NOT EXISTS recruitment_candidates_department ON recruitment_candidates(domain_id, updated_at);
    CREATE TABLE IF NOT EXISTS recruitment_candidate_cvs (
      candidate_id TEXT PRIMARY KEY REFERENCES recruitment_candidates(id), filename TEXT NOT NULL, media_type TEXT NOT NULL,
      content BLOB NOT NULL, digest TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recruitment_candidate_events (
      id INTEGER PRIMARY KEY, candidate_id TEXT NOT NULL REFERENCES recruitment_candidates(id), action TEXT NOT NULL,
      note TEXT NOT NULL, stage TEXT NOT NULL, actor_id TEXT REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS recruitment_candidate_history ON recruitment_candidate_events(candidate_id, id);
    CREATE TABLE IF NOT EXISTS hr_lifecycle_plans (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id),
      employee_id TEXT NOT NULL, employee_name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK(kind IN ('onboarding','offboarding')), target_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open','completed','cancelled')) DEFAULT 'open',
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, input_hash TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS hr_lifecycle_open_employee
      ON hr_lifecycle_plans(domain_id, employee_id, kind) WHERE status = 'open';
    CREATE INDEX IF NOT EXISTS hr_lifecycle_plans_department ON hr_lifecycle_plans(domain_id, status, target_date);
    CREATE TABLE IF NOT EXISTS hr_lifecycle_tasks (
      id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES hr_lifecycle_plans(id), position INTEGER NOT NULL,
      title TEXT NOT NULL, due_date TEXT NOT NULL, assignee_id TEXT NOT NULL REFERENCES users(id),
      revision INTEGER NOT NULL DEFAULT 1, completed_by TEXT REFERENCES users(id), completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS hr_lifecycle_tasks_plan ON hr_lifecycle_tasks(plan_id, position);
    CREATE INDEX IF NOT EXISTS hr_lifecycle_tasks_assignee ON hr_lifecycle_tasks(assignee_id, completed_at, due_date);
    CREATE TABLE IF NOT EXISTS hr_lifecycle_events (
      id INTEGER PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES hr_lifecycle_plans(id),
      task_id TEXT REFERENCES hr_lifecycle_tasks(id),
      action TEXT NOT NULL CHECK(action IN ('created','assigned','completed','finished','cancelled')),
      actor_id TEXT NOT NULL REFERENCES users(id), assignee_id TEXT REFERENCES users(id), created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS hr_lifecycle_events_plan ON hr_lifecycle_events(plan_id, id);
    CREATE TABLE IF NOT EXISTS payroll_connections (
      payroll_id TEXT PRIMARY KEY REFERENCES domains(id), finance_id TEXT NOT NULL REFERENCES domains(id),
      reviewer_id TEXT NOT NULL REFERENCES users(id), revision INTEGER NOT NULL DEFAULT 1,
      connected_by TEXT NOT NULL REFERENCES users(id), connected_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS payroll_batches (
      id TEXT PRIMARY KEY, payroll_id TEXT NOT NULL REFERENCES domains(id), finance_id TEXT REFERENCES domains(id),
      reviewer_id TEXT REFERENCES users(id), source_ref TEXT NOT NULL COLLATE NOCASE, pay_date TEXT NOT NULL,
      payees INTEGER NOT NULL CHECK(payees > 0), net_cents INTEGER NOT NULL CHECK(net_cents > 0),
      status TEXT NOT NULL CHECK(status IN ('draft','submitted','returned','approved','paid')),
      revision INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL REFERENCES users(id),
      edited_by TEXT NOT NULL REFERENCES users(id), submitted_by TEXT REFERENCES users(id),
      payment_ref TEXT COLLATE NOCASE, paid_date TEXT, updated_at TEXT NOT NULL, UNIQUE(payroll_id, source_ref)
    );
    CREATE INDEX IF NOT EXISTS payroll_batch_finance ON payroll_batches(finance_id, status, updated_at);
    CREATE UNIQUE INDEX IF NOT EXISTS payroll_payment_reference ON payroll_batches(finance_id, payment_ref) WHERE payment_ref IS NOT NULL;
    CREATE TABLE IF NOT EXISTS payroll_batch_events (
      id INTEGER PRIMARY KEY, batch_id TEXT NOT NULL REFERENCES payroll_batches(id), action TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id), occurred_at TEXT NOT NULL, pay_date TEXT NOT NULL,
      payees INTEGER NOT NULL, net_cents INTEGER NOT NULL, note TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS payroll_batch_history ON payroll_batch_events(batch_id, id);
    CREATE TABLE IF NOT EXISTS finance_ledger_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT, domain_id TEXT NOT NULL REFERENCES domains(id),
      import_id TEXT NOT NULL REFERENCES finance_imports(id), journal TEXT NOT NULL, period TEXT NOT NULL,
      account TEXT NOT NULL, cost_center TEXT NOT NULL, description TEXT NOT NULL,
      debit_cents INTEGER NOT NULL, credit_cents INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_ledger_scope ON finance_ledger_entries(domain_id, period, account, cost_center);
    CREATE TABLE IF NOT EXISTS finance_versions (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id),
      kind TEXT NOT NULL CHECK(kind IN ('budget','forecast')), label TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('draft','approved')), based_on TEXT REFERENCES finance_versions(id),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
      submitted_by TEXT REFERENCES users(id), submitted_at TEXT,
      approved_by TEXT REFERENCES users(id), approved_at TEXT
    );
    CREATE TABLE IF NOT EXISTS finance_lines (
      version_id TEXT NOT NULL REFERENCES finance_versions(id), period TEXT NOT NULL,
      account TEXT NOT NULL, cost_center TEXT NOT NULL, amount_cents INTEGER NOT NULL,
      PRIMARY KEY(version_id, period, account, cost_center)
    );
    CREATE TABLE IF NOT EXISTS finance_variances (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), period TEXT NOT NULL,
      account TEXT NOT NULL, cost_center TEXT NOT NULL, note TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('open','resolved')),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
      assignee_id TEXT REFERENCES users(id), resolved_by TEXT REFERENCES users(id), resolved_at TEXT,
      resolution_note TEXT, source_snapshot TEXT
    );
    CREATE TABLE IF NOT EXISTS finance_spend (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), title TEXT NOT NULL,
      period TEXT NOT NULL, account TEXT NOT NULL, cost_center TEXT NOT NULL,
      amount_cents INTEGER NOT NULL, reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','approved','declined')),
      requested_by TEXT NOT NULL REFERENCES users(id), requested_at TEXT NOT NULL,
      decided_by TEXT REFERENCES users(id), decided_at TEXT, decision_note TEXT,
      posted_journal TEXT, posted_by TEXT REFERENCES users(id), posted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS finance_closes (
      id TEXT PRIMARY KEY, domain_id TEXT NOT NULL REFERENCES domains(id), period TEXT NOT NULL,
      note TEXT NOT NULL, signed_by TEXT NOT NULL REFERENCES users(id), signed_at TEXT NOT NULL,
      budget_version_id TEXT REFERENCES finance_versions(id), forecast_version_id TEXT REFERENCES finance_versions(id),
      UNIQUE(domain_id, period)
    );
    CREATE TABLE IF NOT EXISTS finance_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, domain_id TEXT NOT NULL REFERENCES domains(id),
      entity_kind TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL,
      actor_id TEXT NOT NULL REFERENCES users(id), note TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS finance_events_scope ON finance_events(domain_id, id);
    ${createAiActivities};
    CREATE INDEX IF NOT EXISTS ai_activities_actor ON ai_activities(actor_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS ai_draft_learning (
      actor_id TEXT PRIMARY KEY REFERENCES users(id),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS ai_chat_learning (
      actor_id TEXT PRIMARY KEY REFERENCES users(id),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1))
    );
    CREATE TABLE IF NOT EXISTS ai_chat_benchmarks (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      model TEXT NOT NULL,
      prompt_version TEXT NOT NULL,
      suite_version TEXT NOT NULL,
      guidance TEXT NOT NULL CHECK (guidance IN ('accuracy', 'completeness', 'relevance', 'clarity')),
      started_at TEXT NOT NULL,
      completed_at TEXT,
      results_json TEXT CHECK (results_json IS NULL OR json_valid(results_json))
    );
    CREATE INDEX IF NOT EXISTS ai_chat_benchmarks_actor ON ai_chat_benchmarks(actor_id, started_at DESC);
    CREATE TABLE IF NOT EXISTS ai_chat_regression_reviews (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES ai_chat_benchmarks(id),
      reviewer_id TEXT NOT NULL REFERENCES users(id),
      decision TEXT NOT NULL CHECK (decision IN ('accepted', 'follow_up')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ai_chat_regression_reviews_run
      ON ai_chat_regression_reviews(run_id, reviewer_id);
    CREATE TABLE IF NOT EXISTS ai_chat_prompt_pilot_events (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      review_id TEXT REFERENCES ai_chat_regression_reviews(id),
      fixture_version TEXT,
      created_at TEXT NOT NULL,
      CHECK ((review_id IS NULL) = (fixture_version IS NULL))
    );
    CREATE INDEX IF NOT EXISTS ai_chat_prompt_pilot_events_actor ON ai_chat_prompt_pilot_events(actor_id);
    ${aiProviderTables.ai_provider_settings};
    ${aiProviderTables.ai_provider_events};
    CREATE TABLE IF NOT EXISTS ai_model_routing (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      default_model TEXT,
      fast_model TEXT,
      reasoning_model TEXT,
      revision INTEGER NOT NULL CHECK (revision >= 1),
      updated_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_jev_pilot (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      model TEXT,
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      report TEXT CHECK (report IS NULL OR json_valid(report)),
      revision INTEGER NOT NULL CHECK (revision >= 1),
      updated_by TEXT NOT NULL REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ai_jev_calibration_runs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      model TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'stopped')),
      started_at TEXT NOT NULL,
      completed_at TEXT,
      report TEXT CHECK (report IS NULL OR json_valid(report))
    );
    CREATE INDEX IF NOT EXISTS ai_jev_calibration_actor ON ai_jev_calibration_runs(actor_id, started_at DESC);
    CREATE TABLE IF NOT EXISTS ai_jev_tuning_runs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'stopped')),
      started_at TEXT NOT NULL,
      report TEXT CHECK (report IS NULL OR json_valid(report))
    );
    CREATE INDEX IF NOT EXISTS ai_jev_tuning_actor ON ai_jev_tuning_runs(actor_id, started_at DESC);
    CREATE TABLE IF NOT EXISTS ai_jev_tuning_selection (
      actor_id TEXT PRIMARY KEY REFERENCES users(id),
      run_id TEXT REFERENCES ai_jev_tuning_runs(id),
      revision INTEGER NOT NULL CHECK (revision >= 1)
    );
  `);
  migrateAiActivities(database);
  migrateAiProviders(database);
  const setupColumns = database.prepare("PRAGMA table_info(setup_events)").all() as { name: string }[];
  if (!setupColumns.some(({ name }) => name === "operation"))
    database.exec("ALTER TABLE setup_events ADD COLUMN operation TEXT NOT NULL DEFAULT 'added' CHECK(operation IN ('added', 'removed'))");
  for (const [column, type] of Object.entries({
    manifest_version: "INTEGER", manifest_digest: "TEXT",
  })) if (!setupColumns.some(({ name }) => name === column)) database.exec(`ALTER TABLE setup_events ADD COLUMN ${column} ${type}`);
  database.exec(`CREATE TABLE IF NOT EXISTS ai_chat_evaluation_cases (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL REFERENCES users(id),
    trace_id TEXT NOT NULL UNIQUE REFERENCES ai_activities(id),
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    history TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(history)),
    expected_question TEXT CHECK (expected_question IN ('department', 'managed_department', 'app', 'scope')),
    fixture TEXT NOT NULL CHECK (fixture IN ('empty', 'sample')),
    answer_match TEXT NOT NULL CHECK (answer_match IN ('contains', 'exact')),
    expected_text TEXT NOT NULL,
    navigation TEXT NOT NULL CHECK (navigation IN ('any', 'none', 'work_queue', 'equipment_app')),
    created_at TEXT NOT NULL,
    CHECK (expected_text <> '' OR navigation <> 'any')
  );
  CREATE INDEX IF NOT EXISTS ai_chat_evaluation_cases_actor ON ai_chat_evaluation_cases(actor_id, created_at DESC);`);
  const evaluationCaseColumns = () => new Set((database.prepare("PRAGMA table_info(ai_chat_evaluation_cases)").all() as { name: string }[])
    .map(({ name }) => name));
  const caseColumns = evaluationCaseColumns();
  if (!caseColumns.has("history") || !caseColumns.has("expected_question")) {
    database.exec("BEGIN IMMEDIATE");
    try {
      const lockedColumns = evaluationCaseColumns();
      if (!lockedColumns.has("history"))
        database.exec("ALTER TABLE ai_chat_evaluation_cases ADD COLUMN history TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(history))");
      if (!lockedColumns.has("expected_question"))
        database.exec("ALTER TABLE ai_chat_evaluation_cases ADD COLUMN expected_question TEXT CHECK (expected_question IN ('department', 'managed_department', 'app', 'scope'))");
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  const benchmarkHasCase = () => (database.prepare("PRAGMA table_info(ai_chat_benchmarks)").all() as { name: string }[])
    .some(({ name }) => name === "evaluation_case_id");
  if (!benchmarkHasCase()) {
    database.exec("BEGIN IMMEDIATE");
    try {
      if (!benchmarkHasCase()) database.exec("ALTER TABLE ai_chat_benchmarks ADD COLUMN evaluation_case_id TEXT REFERENCES ai_chat_evaluation_cases(id)");
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  database.exec(`CREATE INDEX IF NOT EXISTS ai_chat_benchmarks_case
    ON ai_chat_benchmarks(actor_id, evaluation_case_id, started_at DESC) WHERE evaluation_case_id IS NOT NULL`);
  const domainColumns = database.prepare("PRAGMA table_info(domains)").all() as { name: string }[];
  if (!domainColumns.some((column) => column.name === "description"))
    database.exec("ALTER TABLE domains ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  if (!domainColumns.some((column) => column.name === "settings_revision"))
    database.exec("ALTER TABLE domains ADD COLUMN settings_revision INTEGER NOT NULL DEFAULT 1");
  const recruitmentColumns: Record<string, Record<string, string>> = {
    recruitment_roles: { hiring_manager_id: "TEXT REFERENCES users(id)" },
    recruitment_candidates: { review_status: "TEXT NOT NULL DEFAULT 'none' CHECK(review_status IN ('none','pending','completed'))",
      reviewer_id: "TEXT REFERENCES users(id)", review_requested_by: "TEXT REFERENCES users(id)",
      review_outcome: "TEXT CHECK(review_outcome IN ('advance','hold','decline'))" },
    recruitment_candidate_events: { assigned_id: "TEXT REFERENCES users(id)" },
  };
  for (const [table, fields] of Object.entries(recruitmentColumns)) {
    const columns = new Set((database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map(({ name }) => name));
    for (const [name, definition] of Object.entries(fields)) if (!columns.has(name)) database.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  }
  const eventColumns = database.prepare("PRAGMA table_info(case_events)").all() as { name: string }[];
  if (!eventColumns.some((column) => column.name === "clarification_reason")) {
    database.exec("ALTER TABLE case_events ADD COLUMN clarification_reason TEXT");
  }
  const processColumns = database.prepare("PRAGMA table_info(processes)").all() as { name: string }[];
  if (!processColumns.some((column) => column.name === "domain_id")) {
    database.exec("ALTER TABLE processes ADD COLUMN domain_id TEXT REFERENCES domains(id)");
  }
  if (!processColumns.some((column) => column.name === "template_id"))
    database.exec("ALTER TABLE processes ADD COLUMN template_id TEXT");
  if (!processColumns.some((column) => column.name === "uninstalled_at"))
    database.exec("ALTER TABLE processes ADD COLUMN uninstalled_at TEXT");
  if (!processColumns.some((column) => column.name === "uninstalled_by"))
    database.exec("ALTER TABLE processes ADD COLUMN uninstalled_by TEXT REFERENCES users(id)");
  database.exec("CREATE INDEX IF NOT EXISTS processes_template_domain ON processes(template_id, domain_id, uninstalled_at)");
  const userColumns = database.prepare("PRAGMA table_info(users)").all() as { name: string }[];
  if (!userColumns.some((column) => column.name === "job_title")) {
    database.exec("ALTER TABLE users ADD COLUMN job_title TEXT NOT NULL DEFAULT ''");
  }
  if (!userColumns.some((column) => column.name === "department")) {
    database.exec("ALTER TABLE users ADD COLUMN department TEXT NOT NULL DEFAULT ''");
  }
  if (!userColumns.some((column) => column.name === "profile_revision")) {
    database.exec("ALTER TABLE users ADD COLUMN profile_revision INTEGER NOT NULL DEFAULT 1");
  }
  const agentColumns = database.prepare("PRAGMA table_info(agent_definitions)").all() as { name: string }[];
  if (!agentColumns.some((column) => column.name === "source_tools"))
    database.exec("ALTER TABLE agent_definitions ADD COLUMN source_tools TEXT NOT NULL DEFAULT '[\"document\",\"spreadsheet\"]'");
  const agentSourceColumns = database.prepare("PRAGMA table_info(agent_sources)").all() as { name: string }[];
  if (!agentSourceColumns.some((column) => column.name === "source_structure"))
    database.exec("ALTER TABLE agent_sources ADD COLUMN source_structure TEXT");
  const agentRunColumns = database.prepare("PRAGMA table_info(agent_runs)").all() as { name: string }[];
  if (!agentRunColumns.some((column) => column.name === "skill_id"))
    database.exec("ALTER TABLE agent_runs ADD COLUMN skill_id TEXT");
  if (!agentRunColumns.some((column) => column.name === "skill_version"))
    database.exec("ALTER TABLE agent_runs ADD COLUMN skill_version INTEGER");
  const reviewColumns = database.prepare("PRAGMA table_info(agent_run_reviews)").all() as { name: string }[];
  if (!reviewColumns.some((column) => column.name === "addressed_at")) {
    database.exec("ALTER TABLE agent_run_reviews ADD COLUMN addressed_at TEXT");
  }
  const closeColumns = database.prepare("PRAGMA table_info(finance_closes)").all() as { name: string }[];
  if (!closeColumns.some((column) => column.name === "budget_version_id"))
    database.exec("ALTER TABLE finance_closes ADD COLUMN budget_version_id TEXT REFERENCES finance_versions(id)");
  if (!closeColumns.some((column) => column.name === "forecast_version_id"))
    database.exec("ALTER TABLE finance_closes ADD COLUMN forecast_version_id TEXT REFERENCES finance_versions(id)");
  const spendColumns = database.prepare("PRAGMA table_info(finance_spend)").all() as { name: string }[];
  if (!spendColumns.some((column) => column.name === "posted_journal"))
    database.exec("ALTER TABLE finance_spend ADD COLUMN posted_journal TEXT");
  if (!spendColumns.some((column) => column.name === "posted_by"))
    database.exec("ALTER TABLE finance_spend ADD COLUMN posted_by TEXT REFERENCES users(id)");
  if (!spendColumns.some((column) => column.name === "posted_at"))
    database.exec("ALTER TABLE finance_spend ADD COLUMN posted_at TEXT");
  database.exec(`CREATE UNIQUE INDEX IF NOT EXISTS finance_spend_posted_journal
    ON finance_spend(domain_id, posted_journal) WHERE posted_journal IS NOT NULL`);
  const versionColumns = database.prepare("PRAGMA table_info(finance_versions)").all() as { name: string }[];
  if (!versionColumns.some((column) => column.name === "submitted_by"))
    database.exec("ALTER TABLE finance_versions ADD COLUMN submitted_by TEXT REFERENCES users(id)");
  if (!versionColumns.some((column) => column.name === "submitted_at"))
    database.exec("ALTER TABLE finance_versions ADD COLUMN submitted_at TEXT");
  const varianceColumns = database.prepare("PRAGMA table_info(finance_variances)").all() as { name: string }[];
  if (!varianceColumns.some((column) => column.name === "assignee_id"))
    database.exec("ALTER TABLE finance_variances ADD COLUMN assignee_id TEXT REFERENCES users(id)");
  if (!varianceColumns.some((column) => column.name === "resolution_note"))
    database.exec("ALTER TABLE finance_variances ADD COLUMN resolution_note TEXT");
  if (!varianceColumns.some((column) => column.name === "source_snapshot"))
    database.exec("ALTER TABLE finance_variances ADD COLUMN source_snapshot TEXT");
  const documentColumns = database.prepare("PRAGMA table_info(review_documents)").all() as { name: string }[];
  if (!documentColumns.some((column) => column.name === "reference_code"))
    database.exec("ALTER TABLE review_documents ADD COLUMN reference_code TEXT NOT NULL DEFAULT ''");
  if (!documentColumns.some((column) => column.name === "category"))
    database.exec("ALTER TABLE review_documents ADD COLUMN category TEXT NOT NULL DEFAULT ''");
  if (!documentColumns.some((column) => column.name === "owner_id"))
    database.exec("ALTER TABLE review_documents ADD COLUMN owner_id TEXT REFERENCES users(id)");
  if (!documentColumns.some((column) => column.name === "review_due_date"))
    database.exec("ALTER TABLE review_documents ADD COLUMN review_due_date TEXT");
  if (!documentColumns.some((column) => column.name === "description"))
    database.exec("ALTER TABLE review_documents ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  if (!documentColumns.some((column) => column.name === "metadata_revision"))
    database.exec("ALTER TABLE review_documents ADD COLUMN metadata_revision INTEGER NOT NULL DEFAULT 1");
  if (!documentColumns.some((column) => column.name === "archived_at"))
    database.exec("ALTER TABLE review_documents ADD COLUMN archived_at TEXT");
  database.exec(`CREATE UNIQUE INDEX IF NOT EXISTS review_documents_reference
    ON review_documents(domain_id, reference_code COLLATE NOCASE) WHERE reference_code <> ''`);
  for (const tool of toolManifests) {
    database.prepare(`INSERT INTO tools (id, kind, name, description) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description`)
      .run(tool.id, tool.kind, tool.name, tool.description);
    for (const object of Object.values(tool.objects)) {
      database.prepare(`INSERT INTO objects (id, kind, name, description) VALUES (?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description`)
        .run(object.id, object.kind, object.name, object.description);
      database.prepare("INSERT OR IGNORE INTO tool_object_links (tool_id, object_id) VALUES (?, ?)").run(tool.id, object.id);
    }
  }
  database.prepare(`INSERT OR IGNORE INTO objects (id, kind, name, description) VALUES
    ('contracts', 'contract_documents', 'Contracts', 'Source documents uploaded to contract agents'),
    ('obligations', 'contract_obligations', 'Obligations', 'Approved obligations linked to source contracts')`).run();
  database.prepare(`INSERT OR IGNORE INTO agent_object_links
    (agent_id, object_id, role, required, added_by, added_at)
    SELECT id, 'contracts', 'input', 1, created_by, updated_at FROM agent_definitions
    WHERE template_id = 'contract-obligations'`).run();
  database.prepare(`INSERT OR IGNORE INTO department_flow_maps
    (id, domain_id, draft, revision, approved_version, approved_revision, updated_by, updated_at)
    SELECT domain_id, domain_id, draft, revision, approved_version, approved_revision, updated_by, updated_at
    FROM department_process_maps`).run();
  database.prepare(`INSERT OR IGNORE INTO department_flow_map_versions
    (map_id, version, definition, approved_by, approved_at)
    SELECT domain_id, version, definition, approved_by, approved_at FROM department_process_map_versions`).run();
  database.prepare(`INSERT OR IGNORE INTO agent_object_links
    (agent_id, object_id, role, required, added_by, added_at)
    SELECT id, 'obligations', 'output', 1, created_by, updated_at FROM agent_definitions
    WHERE template_id = 'contract-obligations'`).run();
  connection = database;
  return database;
}

export function transaction<T>(work: () => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    database.exec("COMMIT");
    return result;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
