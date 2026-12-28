# Supabase empty-database deployment

Use this procedure once for a new Flow in Motion Supabase project. Do not
create application tables manually in the dashboard. For an authorized release,
follow the [database release runbook](database-release.md).

## 1. Create two database passwords

Generate and store two different strong passwords in the team password
manager:

- `research_tracker_migration`: used only for application schema migrations.
- `research_tracker_app`: used only by the NestJS Lambda at runtime.

Do not reuse the Supabase `postgres` password and do not commit any password.

## 2. Configure the local `.env`

From Supabase **Connect**, copy the shared pooler host. Use Session mode on port
5432 for bootstrap/migrations and Transaction mode on port 6543 for Lambda.

```dotenv
POSTGRES_DB=postgres

POSTGRES_BOOTSTRAP_HOST=<shared-pooler-host>
POSTGRES_BOOTSTRAP_PORT=5432
POSTGRES_BOOTSTRAP_USER=postgres.<project-ref>
POSTGRES_BOOTSTRAP_PASSWORD=<Supabase database password>
POSTGRES_BOOTSTRAP_SSL_MODE=require

POSTGRES_MIGRATION_HOST=<shared-pooler-host>
POSTGRES_MIGRATION_PORT=5432
POSTGRES_MIGRATION_USER=research_tracker_migration.<project-ref>
POSTGRES_MIGRATION_PASSWORD=<migration-role password>
POSTGRES_MIGRATION_SSL_MODE=require

POSTGRES_HOST=<shared-pooler-host>
POSTGRES_PORT=6543
POSTGRES_RUNTIME_USER=research_tracker_app.<project-ref>
POSTGRES_RUNTIME_PASSWORD=<runtime-role password>
POSTGRES_SSL_MODE=require
```

The host must be copied exactly. Do not construct the pooler cluster number.

## 3. Bootstrap restricted roles

```bash
pnpm --filter @research-tracker/migrations db:bootstrap:supabase
```

The command is idempotent. It creates or updates the two fixed roles and never
prints their passwords.

After this succeeds, remove the `POSTGRES_BOOTSTRAP_*` variables from any
deployment configuration. They are never used by the application.

## 4. Apply the committed migrations once

```bash
pnpm --filter @research-tracker/migrations db:migrate
```

This must use `POSTGRES_MIGRATION_USER`, not `POSTGRES_RUNTIME_USER`.

## 5. Verify the final database

```bash
pnpm --filter @research-tracker/migrations db:verify
```

The verifier validates the complete migration ledger, table and function
security, and reference data. Add `--empty` for a new project to check that
application data tables are empty.

## 6. Configure Lambda

Store the transaction-pooler runtime values and a dedicated server-only
Supabase secret key in the Lambda environment or AWS Secrets Manager. Create
the key under **Supabase Dashboard > Settings > API Keys**; never expose it to
the frontend:

```dotenv
POSTGRES_HOST=<shared-pooler-host>
POSTGRES_PORT=6543
POSTGRES_DB=postgres
POSTGRES_RUNTIME_USER=research_tracker_app.<project-ref>
POSTGRES_RUNTIME_PASSWORD=<runtime-role password>
POSTGRES_SSL_MODE=require
POSTGRES_CONNECT_TIMEOUT_MS=5000
POSTGRES_QUERY_TIMEOUT_MS=10000
POSTGRES_IDLE_TIMEOUT_MS=10000
SUPABASE_SECRET_KEY=sb_secret_<value>
```

Do not deploy the Supabase database admin password or migration-role password
to Lambda. The secret key is used only by the authenticated account-deletion
endpoint and must remain server-side.

On the approved staging project, verify TLS and transaction-local request
context through the runtime pooler before handing over the API:

~~~sh
SUPABASE_POOLER_INTEGRATION_TEST=true corepack pnpm --filter @research-tracker/migrations exec dotenv -e ../../.env -- corepack pnpm --filter @research-tracker/api exec jest supabase-transaction-pooler.integration.spec.ts --runInBand
~~~

## 7. Future schema changes

Use the [database release runbook](database-release.md) for upgrades and recovery.
