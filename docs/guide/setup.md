[Daywide](../../README.md) / [Guides](README.md)

# Setup and administration

[Run locally](#run-locally) · [Storage and AI provider](#storage-and-ai-provider) · [Accounts and access](#accounts-and-access) · [Back up the pilot database](#back-up-the-pilot-database)

## Run locally

Use **Node.js 24 or newer**. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [Daywide on localhost](http://127.0.0.1:3000), choose **Admin** under **Test profile** and select **Continue as test profile**. Try **Tools → Organisation chart** to explore the directory, or start a draft with the **Flexible work** template under **Request forms**. You can explore these features without an AI key.

> **Local development only.** The fictional profiles share a database and keep their changes. Use a separate `WORKSHAPE_DB` for testing and keep the development server on loopback. See [Test with multiple roles](#test-with-multiple-roles).

## Storage and AI provider

Daywide was previously called Workshape. Existing installations keep their `WORKSHAPE_*` settings, database paths, sign-in sessions and MCP configuration. Daywide can still open existing process and map exports.

By default, Daywide creates an empty SQLite database at `data/workshape.sqlite`. Set `WORKSHAPE_DB` to use a different file.

### Connect the AI provider

The server uses `gpt-6.2-sol` by default. Set `OPENAI_MODEL` to select another model that supports structured output. Set `OPENAI_API_KEY` on the server, or have the signed-in function owner add or replace the provider key in **Account → Administration**.

- **Local development.** The loopback launcher creates a private encryption key beside the SQLite file. The development command trusts the operating system certificate store so AI calls work on managed networks that use a private certificate authority.
- **Deployment.** Set `WORKSHAPE_CREDENTIAL_KEY` to a 32-byte base64 value before adding a key in the UI. You can generate one with `openssl rand -base64 32`. Daywide encrypts the saved provider key in SQLite. Back up the encryption key securely with the database. Losing or changing it makes the saved provider key unusable.

The function owner can set the default, fast, and reasoning model IDs under **Administration → AI provider → Model routing**. A blank field inherits `OPENAI_MODEL`, `OPENAI_FAST_MODEL`, or `OPENAI_REASONING_MODEL` from the server. The built-in fast and reasoning models are `gpt-6-luna` and `gpt-6.3-astra`. If you override the default model, unconfigured tiers inherit that override. The fast tier handles short direct questions, table descriptions, and prompt checks. The reasoning tier handles involved chat requests, app drafts, and prompt rewrites. All tiers use the configured OpenAI provider and need structured-output support. If a routed model returns a 404, Daywide tries the default once within the same request budget. **AI Activity** shows the model that handled the turn, and the evaluation view filters guidance by model.

## Accounts and access

For local development, the sign-in page offers one-click fictional admin, HR, manager, and employee profiles. They are created on first use and share the selected local database. Use a separate `WORKSHAPE_DB` for synthetic development data. The launcher is enabled by `npm run dev`, which binds to loopback; it is disabled in production, when `WORKSHAPE_PUBLIC_URL` is set, and for non-loopback forwarded addresses. Do not expose the development server through a proxy or public URL.

### Provision individual accounts

Create an account for each participant with `npm run account -- add`. Supply the password on standard input. In the interactive example below, type at least 15 characters, press Enter, and then send EOF with Ctrl+D. `stty` hides password input.

```sh
stty -echo
npm run --silent account -- add --email "$WORKSHAPE_OWNER_EMAIL" --name "$WORKSHAPE_OWNER_NAME" --role function_owner
stty echo
```

Set `WORKSHAPE_OWNER_EMAIL` and `WORKSHAPE_OWNER_NAME` to the real first owner's details before running the command. Use `manager`, `hr`, or `employee` for additional accounts, or let the function owner add them in **Accounts**. Create the manager before the employee and pass `--manager "$WORKSHAPE_MANAGER_EMAIL"` when provisioning an employee at the command line. Approval forms require an assigned manager. Service requests route directly to a department responder. Each person signs in with their own account. The function owner opens **Request forms → Manage forms → New request form**, chooses a starting point, previews the form, and publishes it.

Anyone can change their own password in **My account** after signing in. This signs them out of all browser sessions and revokes local MCP tokens. For recovery when a person cannot sign in, a server operator can use `npm run --silent account -- set-password --email "$WORKSHAPE_USER_EMAIL"` with the new password on standard input, using the same hidden-input steps above. The operator must share the replacement password through an approved private channel. Existing OAuth access tokens are managed by their issuer and are not revoked by this local command.

### Test with multiple roles

With `npm run dev`, the login page includes a **Test profile** dropdown for four fictional profiles: Admin, HR reviewer, Manager, and Employee. Choose one and select **Continue as test profile**. The avatar at the bottom of the sidebar opens the same dropdown, so you can switch without signing out. The avatar menu labels the active identity **Local test**. Daywide records actions under that profile. Switching replaces and revokes the previous browser session. The profiles keep their own records and ordinary role permissions; this does not grant department or Recruitment tool access. Assign those memberships separately when setting up a test department. Password sign-in remains available.

This launcher works only in development with `WORKSHAPE_DEV_LAUNCHER=1` (set by `npm run dev`), a loopback request, and no `WORKSHAPE_PUBLIC_URL`. Production, public hosts, and requests forwarded from non-loopback addresses do not expose or accept development profile sign-in.

On a local test database, set `WORKSHAPE_TEST_IMPERSONATION=1` and leave `WORKSHAPE_PUBLIC_URL` unset. Run `npm run --silent account -- setup-test` with a new admin password on standard input, using the hidden-input steps above. This creates `admin@workshape.test` as the function owner and adds synthetic manager, HR, and employee profiles. The test employee reports to the test manager.

Run `npm run dev` with the same settings and sign in as the admin. Open **Account options**, choose a role under **Test as**, and select **Switch profile**. While impersonating, open the avatar menu to switch profiles or select **Return to admin**. Requests and decisions are saved under the active test profile. This owner-only impersonation is bound to the original browser session and grants no MCP access.

## Back up the pilot database

Use a persistent database location for a deployed pilot. The backup command makes a consistent SQLite copy while the app is running. Store the backup in a restricted location and test restoration before relying on it.

```sh
npm run backup -- /secure/backups/workshape-2026-11-28.sqlite
```

To restore, stop every Daywide process, keep a copy of the current database files, then copy the chosen backup to the path set by `WORKSHAPE_DB` (or `data/workshape.sqlite`). Remove any old `-wal` and `-shm` files at that destination before restarting. Restore the database and its surrounding access controls together; a backup contains account and case data.
