[Daywide](../../README.md) / [Guides](README.md)

# Development and verification

[MCP](#mcp) · [Tool manifests](#tool-manifests) · [Verify](#verify)

## MCP

Connect Codex or Claude Code to `/api/mcp` over Streamable HTTP using the project configuration in `.codex/config.toml` or `.mcp.json`. Local Claude Desktop can launch the same tools over stdio without a web deployment. See [MCP client setup](../mcp-clients.md) for local and deployed connections.

The tools list published processes, describe an intake form, submit a request, list the participant's cases, read an accessible case, check its minimal status, and answer a clarification. `get_request` includes submitted answers and shared case history, so use it only when those details are needed. A `submit_request` retry must reuse the original UUID in `requestKey`; a clarification response must use the current event ID returned by `get_request`. Review decisions, delegation, process changes, and publication stay in the web app.

For local testing, start the app with `WORKSHAPE_ALLOW_LOCAL_MCP_TOKENS=1`, then issue an eight-hour bearer token for an existing participant:

```sh
npm run --silent account -- token --email "$WORKSHAPE_USER_EMAIL"
```

Send the token in the MCP client's `Authorization: Bearer` header. For remote MCP, configure an HTTPS deployment with a persistent volume and set `WORKSHAPE_PUBLIC_URL`, `MCP_OAUTH_ISSUER`, and `MCP_OAUTH_JWKS_URL`. Configure the issuer to issue JWT access tokens for the published `/api/mcp` URL with the `workshape:access` scope. When provisioning users, pass their matching OAuth subject with `--subject`. Remote configuration disables local tokens.

## Tool manifests

All twenty-three built-in tools have versioned YAML definitions under [`tools/`](../../tools/), covering objects, table bindings, existing roles, forms, pages, imports, workflow references and implemented AI skills. The Finance bundle contains six tools. After editing, run `npm run tools:generate`; `npm run tools:check` validates every definition, shared object and dbt reference and rejects stale generated data. Setup shows each bundle for human review and records its version and fingerprint. See [Tool manifests](../tool-manifests.md) for the supported contracts and permission boundaries.

## Verify

Run `npm run test:release` for the type, server-test and production browser gate. Install Chromium once with `npx playwright install chromium`. The browser suite uses fictional accounts and an automatically cleaned temporary database. See [browser checks](../browser-tests.md) for coverage, filtering, CI setup and failure traces.

```sh
npm run check
npm run test
npm run build
```

Run `npm run test:hr-payroll` for the focused HRIS, onboarding/offboarding, checklist AI, payroll handoff, and work queue regressions. These use synthetic records and an in-memory database; provider responses are mocked, including invalid output, provider failure, and access revocation.

Run `npm run test:tools` for the focused regressions across all twenty-three built-in tools. `npm run ai:tools` makes seven synthetic live-provider requests, covering the seven manifest-backed tool skills in an isolated in-memory workspace. Use `npm run ai:tools -- --hris` for the HRIS rule check. Use `npm run ai:tools -- --registers` for just the two notes skills. Use `npm run ai:tools -- --library` to check a document summary, invoice comparison and department handoff. See [Built-in tool verification](../tool-verification.md) for the production browser journeys, saved-record checks, findings and evaluation limits.

Run `npm run ai:workflows` to exercise a fictional starter kit pickup, incident and replenishment across Operations, People and Finance. This uses the configured OpenAI provider for four tasks and incurs usage. Each run saves its own database and report under the ignored `data/workflows/` directory, then verifies the records in a new process. Use `npm run ai:workflows -- --offline` to test manual recovery with the provider disabled. See [Saved workflow checks](../tool-verification.md#saved-workflow-checks) for replay and inspection.

Run `npm run ai:hr-checklists` for six live requests covering onboarding and offboarding with standard, remote, and onsite arrangements. It uses the configured provider key and fast/default model routing, then creates fixture accounts and traces in a separate in-memory process. The operator's workspace receives no fixture records. The JSON report includes synthetic task proposals, model metadata, timing, contract outcomes, and metadata-only trace spans with provider usage and failure details. Save a machine-readable report with `npm run --silent ai:hr-checklists > /tmp/hr-checklist-report.json`; the in-memory traces are discarded at exit. Review the proposals for starter-task coverage, arrangement fit, neutral wording, and human approval boundaries. Passing the count, uniqueness, and offset checks does not establish task quality. This command incurs provider usage and exits unsuccessfully if any request fails. See the [HR and payroll evaluation](../hr-payroll-evaluation.md) for the observed scope and limits.
