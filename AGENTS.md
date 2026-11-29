# Working on Workshape

Workshape is an open-source, AI-assisted builder for governed internal work. The working pilot is HR, but the design should support other functions without turning each request into a custom app. Read [product purpose](docs/product-purpose.md), [technology review](docs/technology-review.md), and [local setup](README.md) when the change touches those areas. Use the current code and user decisions as the source of truth; do not rebuild an existing feature from an older chat or plan.

## Product model

- **Apps** are versioned processes: an owner drafts and previews; an authorized human publishes; employees submit cases; assigned reviewers act; history records what happened. Published definitions govern intake and routing, and existing cases retain their starting version.
- App templates can be installed as department drafts and uninstalled without deleting cases or versions. Uninstalled apps stop new requests; reinstalling restores the same process. Keep install state separate from publication and check it at list, direct-intake, and submission paths.
- **Objects** own reusable records. **Tools** work with linked objects. **Agents** turn source objects into reviewed output objects and may reference other department objects and tools. Resource links never grant record access; a supported template governs which linked tools a run may execute. Contract obligations can use an attached Organisation chart for a read-only owner check, with the result saved for human review. **Templates** configure supported apps or tool/object bundles. **Departments** group apps, tools, agents, and shared objects; legacy domain IDs and routes remain in place, and department placement does not grant record access. Keep the built-in Employee list and Organisation chart as an object and linked tool.
- Support both manual and AI-assisted setup. AI may suggest a structured draft, template, or department and ask about ambiguity. Show the proposed outcome for an authorized person to review and approve before publishing, changing access, or adding resources. AI output is data, never executable UI, arbitrary commands, or a permission decision.
- Keep the web experience refined and compact. Show each item once, make the next action clear, and explain blockers where the user can fix them. Keep intake and preview on one field contract. Preserve input on recoverable errors. Support keyboard use, narrow screens, and a text equivalent for diagrams. Prefer the existing React component catalog; add A2UI only for a concrete agent-client interaction.

## Implementation boundaries

- Authenticate and validate at web, server-action, API, and MCP entry points; enforce authorization again in the shared server operation. Resolve identity and resource attributes from trusted state. UI visibility and client-supplied roles have no authority. Keep browser and MCP authentication separate.
- `src/lib/process.ts` owns definition schema; `src/lib/workflow.ts` owns process and case transitions; `src/lib/organisation.ts` owns the employee object and chart data; `src/lib/module-setup.ts` owns department placement and template approval; `src/lib/agents.ts` owns agent definitions, sources, proposals, and approval; `src/lib/team-tools.ts` owns Action tracker and shared Document review/registry records and transitions; `src/lib/db.ts` owns SQLite setup. App Router pages and components render these operations. Keep existing databases and published versions readable.
- Preserve idempotent submissions, stale-decision checks, recorded participants, and case history. A case is readable by its requester and recorded reviewers; only its current assignee may take a valid state action. The function owner publishes; the process owner or function owner edits a process and its outgoing links. Any wider access needs an explicit policy and allow/deny tests across list, direct-read, mutation, export, and MCP paths that use the operation.
- Return only the data each caller needs. MCP status omits submitted answers. Treat case notes as shared with participants. Keep credentials, case content, and prompts out of logs. Send case data to a model only when necessary and authorized.
- Use the configured server-side AI provider with validated structured output. Keep manual authoring and review available when it fails; do not present canned output as live AI. Development profiles must remain clearly labeled, bound to loopback, and unavailable on a public URL.

## Working efficiently

- Inspect the current working tree and relevant implementation before editing. Preserve in-progress work. Make the smallest coherent change that completes the user's request, and update nearby docs only when behavior or setup changes.
- For behavior changes, run `npm run check`, `npm test`, and `npm run build`, plus a focused browser pass as the intended user. Test meaningful permission boundaries and the normal entry point. For AI changes, use synthetic input to check provider success when configured and failure behavior; report any unavailable live-provider check. For docs-only edits, check the diff and links; do not run the application suite without a concrete risk.
- Report what changed, what was verified, what could not be verified, and any behavior-shaping assumption. Do not claim a larger platform capability than the implemented slice supports.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
