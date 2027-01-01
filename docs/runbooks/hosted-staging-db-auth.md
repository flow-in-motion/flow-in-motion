# Free hosted staging database and Auth

## Release status

The signed-in Supabase owner has used both active Free project slots. The dashboard disabled project creation. Codex2 recorded the dedicated Free organization and is coordinating project availability and the Render deployment. The empty-project setup, provider roles, hosted TLS and pooler, real Supabase sign-in, and hosted access checks require that project. This release keeps custom SMTP and DNS changes deferred. [Supabase Free plan limits](https://supabase.com/docs/guides/platform/billing-on-supabase#free-plan)

## Provision the dedicated project

Use a new Singapore Supabase Free project under the dedicated staging organization. Verify the Free plan in the dashboard, then record the organization ID, project reference, shared pooler hostname, and database CA from that project. Give the project fresh credentials. Keep email/password and email confirmation enabled. Turn off public signups, anonymous sign-ins, other Auth providers, and the Data API. Verify an ES256 or RS256 JWT signing key. Use the exact staging frontend origin for the Auth Site URL. [Supabase shared pooler](https://supabase.com/docs/guides/database/connecting-to-postgres) · [Auth redirect settings](https://supabase.com/docs/guides/auth/redirect-urls)

Use the staging project’s own keys and credentials in an owner-access-only `.env.staging.local` file. The commands parse that named file directly and ignore the repository root `.env` and inherited database settings. Set the approval value from a separate dashboard readback of the dedicated Free organization and project. The scripts reject the known production project even if a configuration file supplies a different production reference.

```dotenv
FLOW_STAGING_FREE_ORG_ID=<free-org-id>
FLOW_STAGING_PROJECT_REF=<staging-project-ref>
FLOW_PRODUCTION_PROJECT_REF=<known-production-project-ref>
FLOW_STAGING_APPROVED_TARGET=<verified-free-org-id>/<verified-staging-project-ref>
FLOW_STAGING_POOLER_HOST=<staging-shared-pooler-host>
FLOW_STAGING_POSTGRES_CA="<staging PEM certificate with escaped newlines>"
FLOW_STAGING_BOOTSTRAP_PASSWORD=<staging-project-postgres-password>
FLOW_STAGING_MIGRATION_PASSWORD=<generated-staging-migration-password>
FLOW_STAGING_RUNTIME_PASSWORD=<generated-staging-runtime-password>
FLOW_STAGING_SUPABASE_PUBLISHABLE_KEY=<staging-sb_publishable-key>
FLOW_STAGING_SUPABASE_SECRET_KEY=<staging-sb_secret-key>
FLOW_STAGING_OWNER_PASSWORD=<generated-synthetic-owner-password>
FLOW_STAGING_MEMBER_PASSWORD=<generated-synthetic-member-password>
FLOW_STAGING_OUTSIDER_PASSWORD=<generated-synthetic-outsider-password>
FLOW_STAGING_API_URL=https://<staging-service>.onrender.com
FLOW_STAGING_ACCESS_PASSWORD=<staging-site-passphrase-if-gated>
```

Use distinct generated passwords of at least 20 characters for the three database roles and distinct generated passwords of at least 20 characters for the three fixture users. A gated site uses the separately configured reviewer passphrase. The API gets the runtime database role on port `6543`, `verify-full`, the staging CA, and the staging Auth credentials. Keep bootstrap and migration credentials in the operator’s configuration. First-time Auth identity checks and account deletion use the server-only secret key.

## Set up, verify and reset

From the root of the reviewed local worktree, install locked dependencies and run:

```sh
corepack pnpm install --frozen-lockfile
node scripts/staging/database.mjs setup .env.staging.local
node scripts/staging/database.mjs verify .env.staging.local
node scripts/staging/database.mjs reset .env.staging.local
node scripts/staging/auth-smoke.mjs .env.staging.local
```

`setup` uses the shared session pooler on port `5432`. It checks that the fresh project has no Auth users or application objects and writes a private target marker. It bootstraps separate migration and runtime roles, plans and applies the integration candidate’s journal, checks the migration ledger and grants, and verifies the runtime role through the transaction pooler. A retry requires the same project marker. Use this setup path as the first database write in the project, before adding reviewer accounts. Keep the bootstrap password available only to the database operator. `verify` and `reset` run without it.

`reset` verifies the target and migration ledger, creates or reuses three tagged email-confirmed Supabase Auth identities, and checks that each can sign in. It rebuilds one fixture workspace in a transaction. The workspace, project, and private task IDs are stable across resets. The script keeps the Auth accounts and their passwords and preserves separate workspaces and reviewer identities. Save any temporary work in that fixture workspace before resetting it.

| Fixture | Email | Expected access |
| --- | --- | --- |
| Owner | `owner@flow-in-motion-staging.example.com` | Reads the seeded workspace, private project and private task |
| Limited member | `member@flow-in-motion-staging.example.com` | Reads the workspace membership, with private project and task access denied |
| Outsider | `outsider@flow-in-motion-staging.example.com` | Fixture workspace, project and task access denied |

Run `auth-smoke.mjs` once Codex2’s reviewed staging service is up. It checks that the gated frontend targets the approved Auth project, verifies anonymous denial even when the site gate has been passed, signs in as the three fixtures, checks their app access, and revokes the refresh sessions it obtained. Codex2 manages named reviewer accounts separately. Codex5’s QA suite creates and cleans up run-specific synthetic accounts and workflows. Run fixture resets and reviewer provisioning between QA runs so the operators can verify the expected Auth accounts.

## Deferred delivery and password recovery drill

Run this drill with an approved email-enabled staging build that serves the confirmation and recovery callbacks, an approved SMTP sender, and an operator-controlled inbox. The reviewer build requires closed signup at startup and omits those callback pages. Resend Free’s test sender is limited to the account’s own address. Sending to other addresses requires a verified sender domain. Any DNS work needs separate approval. A new Supabase Free project’s default mail service is restricted to team addresses and cannot customize these templates. [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Free template restrictions](https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier) · [Resend test sender](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)

1. Configure only the staging Auth project to use the approved custom SMTP provider. Disable click tracking and set the email minimum interval to 60 seconds. Allow only the staging confirmation and recovery callback paths. Ensure the signup redirect retains its URL-encoded `returnTo` query. [Supabase Auth email templates](https://supabase.com/docs/guides/auth/auth-email-templates)
2. Use the signup and recovery template links below. Start the staging service with signup closed, then open signup for the supervised test window. Keep email confirmation required and anonymous Auth disabled. Leave the service gate enabled. If the service restarts during the drill, close signup so it can start again.

   ```html
   <!-- Signup. The Flow in Motion client always supplies returnTo. -->
   <a href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=signup">Confirm staging account</a>
   <!-- Password recovery. Site URL is the exact staging origin without a trailing slash. -->
   <a href="{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&amp;type=recovery">Reset staging password</a>
   ```

3. Add `FLOW_STAGING_APP_URL` with the exact staging frontend origin and set `FLOW_STAGING_EMAIL_INBOX` and `FLOW_STAGING_EMAIL_APPROVAL` to the same approved address. From an interactive terminal run `node scripts/staging/auth-smoke.mjs .env.staging.local --email`. Copy the actual links from the inbox into the hidden prompts. The command checks both callback routes serve the app, validates receipt and link parameters, verifies each token once, checks the new password works and the old one fails, and checks deletion of the temporary Auth user.
4. Close signup immediately after the drill and run `database.mjs verify` again. Record delivery outcome, callback route, replay outcome, password results, and cleanup status without collecting email links or credentials. The script consumes the one-time links via Supabase Auth directly. An additional paired-browser check can exercise the actual callback UI with fresh test links during the approved window.

## Local evidence and recovery scope

The local verification uses dummy provider roles and synthetic IDs to check first setup, applied migrations, two consecutive fixture resets, bounded rollback, and RLS under the runtime role. To repeat it, use a disposable PostgreSQL loopback cluster with no application or provider roles and set `FLOW_STAGING_LOCAL_TEST_URL` to its `postgres` database as `postgres` before running `node --test scripts/staging/database.test.mjs`. Run the existing `db:ci` on the same kind of disposable instance for migration rollback, replay, and upgrade rehearsal. Free staging recovery is a fresh synthetic rebuild from the reviewed Git revision and reset recipe. A managed backup and restore exercise requires separate provider capability and approval. [Supabase database backups](https://supabase.com/docs/guides/platform/backups)

On 29 December 2026, PostgreSQL 18.6 passed the staging fixture suite, the database CI suite with 105 migrations through `0120_note_parent_visibility`, and all 34 API workflow tests. The API suite used Auth test doubles. Hosted PostgreSQL, Supabase Auth, and outbound email remain release dependencies.
