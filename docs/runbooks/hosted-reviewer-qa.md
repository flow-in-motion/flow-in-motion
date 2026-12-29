# Automated QA for the hosted reviewer release

Use this gate on the passphrase-protected Render reviewer service and its isolated Supabase Free project. The same Render origin serves the app, assets, health and API. Use generated synthetic identities. The named reviewer accounts are outside fixture creation and deletion.

## Release handoff

| Owner | Supply or record |
| --- | --- |
| Codex2, integration | Approved Render origin, deployed commit SHA, staging Supabase ref, private source approval and Free deployment evidence. Load the gate passphrase and staging Auth keys through the approved secret store. |
| Codex4, database | Confirm the separate Supabase Free project. Provide the staging ref, ledger revision, successful empty verification before seeding, and pooler/CA configuration. Use the staging migration and runtime credentials from the approved secret store. |
| QA | Run the checks below for the deployed SHA. Report passed, failed and skipped checks, the browser tab cleanup readback, and any fixture cleanup exceptions. Share the two release notes and synthetic preview after integration review. |

## Run order

1. Install the locked dependencies from the repository root with `corepack pnpm install --frozen-lockfile`. Run `node --test tests/e2e/hosted-target.test.mjs` locally. These guard and probe tests use mocked responses and need no credentials.
2. After Codex4 applies the migrations, run `corepack pnpm --dir tests/e2e test:hosted:data` with `FLOW_QA_DB_MODE=empty` before seeding. Repeat with `populated` after seeding or after an approved restore. The gate checks the ledger, catalog, connection security and context-free runtime isolation. It applies no migrations.
3. Run `corepack pnpm --dir tests/e2e test:hosted` with `FLOW_QA_DB_MODE=populated` and `FLOW_QA_AUTH_LINKS=1` for the API, database and Auth-link checks. Review each result individually. A skip is an open gate. To run app HTTP checks alone, use `node --test tests/e2e/hosted-app.test.mjs`.
4. Use the paired Playwright Chrome extension for the authenticated browser journey. In a single session create an isolated, blank tab for this QA run. Run `runHostedBrowser(page, env)` from `tests/e2e/hosted-browser.mjs` using the paired server's code runner. Use the tab created for this run. Open no other tabs. A result with `passed: false` fails the browser gate. Close the owned tab with `browser_tabs` and verify the close by readback in the same session. If the close returns `No open tabs`, that response is the readback. Otherwise confirm the owned tab is absent using an inventory that opens no tabs.

Pass the browser runner the app QA settings through the MCP process environment or an operator-only file outside the repository. For the file option, the runner can import Node's `readFile` and `parseEnv` and pass the parsed object as `env`. Supply only file paths in the tool argument. Keep password, cookie, Auth headers and unredacted Playwright action logs out of release evidence.

```js
async (page) => {
  const { readFile } = await import('node:fs/promises');
  const { parseEnv } = await import('node:util');
  const { runHostedBrowser } = await import('file:///absolute/path/to/tests/e2e/hosted-browser.mjs');
  const env = parseEnv(await readFile('/private/path/to/qa-settings', 'utf8'));
  return runHostedBrowser(page, env);
}
```

| Setting | Value |
| --- | --- |
| `FLOW_QA_SYNTHETIC_ONLY` | `1` after the coordinator verifies the deployment and data scope |
| `FLOW_QA_APP_ORIGIN` | Exact approved staging-named Render HTTPS origin, without a trailing slash |
| `FLOW_QA_STAGE_REF`, `FLOW_QA_AUTH_ORIGIN` | Isolated project ref and its matching `https://<ref>.supabase.co` origin |
| `FLOW_QA_COMMIT`, `FLOW_QA_ACCESS_PASSWORD` | Full approved **deployment** SHA and the gate passphrase. Required for app and Auth-link checks. |
| `FLOW_QA_AUTH_PUBLISHABLE_KEY`, `FLOW_QA_AUTH_SECRET_KEY` | Staging project keys for app and Auth-link checks |
| `FLOW_QA_DB_MODE` | `empty` before seeding, `populated` for later checks |
| `FLOW_QA_DB_POOLER_HOST`, `FLOW_QA_DB_SSL_CA` | Staging Supabase pooler host and PEM CA. The verifier uses session port 5432 and runtime port 6543. |
| `FLOW_QA_DB_MIGRATION_PASSWORD`, `FLOW_QA_DB_RUNTIME_PASSWORD` | Staging-only role passwords for the database verifier |
| `FLOW_QA_AUTH_LINKS` | `1` enables admin-generated signup and recovery token verification without sending mail |

## Evidence and boundaries

- **Access and workflows.** The HTTP gate tests locked routes and a compiled asset, secure cookie attributes, the deployed Git SHA, the frontend Auth binding and bearer authentication after unlocking. A synthetic owner and invitee exercise workspace isolation, task and note invitations, wrong recipient and replay denial, revocation, dashboard data, calendar edits and account deletion. The paired browser exercises both sign-ins, workspace onboarding, the same event in the agenda and Calendar, a retry, and sign-out.
- **Free-tier recovery and performance.** The first access has at most five 15-second probes with four seconds between attempts. Three warm serial PostgreSQL readiness samples each have a five-second budget. The browser measures sign-in to a visible Dashboard and simulates up to four failed project reads locally before retrying. These checks use a single browser session and no background traffic. Capacity and managed restore remain separate approval gates.
- **Email.** Outbound mail is disabled for this release. The no-send check verifies hosted signup and recovery token exchanges, single use, redirects, Auth sign-in and synthetic fixture removal. SMTP delivery, inbox receipt, password change and SES remain unverified under this scope.
- **Fixture exceptions.** If a request fails around creation or deletion, use the synthetic run tag, email and app UUID from the report to reconcile only that fixture. If the application account is pending deletion, use the [account deletion recovery runbook](resume-account-deletion.md) on the same staging project. Confirm the application and Auth records are removed before signing off a failed cleanup.
