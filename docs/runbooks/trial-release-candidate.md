# Trial release candidate: readiness on 29 December 2026

Branch `trial/integration-rc`, local only. Engineering target: 15 January 2027.
Validation trial: 18 January 2027.

The candidate is verified on a developer machine with synthetic data. It has
not run on hosted infrastructure, and nothing has been pushed, deployed or
provisioned. The open gates below decide whether the trial can start.

## Verified locally

| Check | Result |
| --- | --- |
| Migration gate (`db:ci`): clean install, 105 migrations, upgrade from `0112` with older synthetic rows, rollback, drift, row security, invitation and deletion races | Pass on PostgreSQL 17.12 through `0120`. Versions 15, 16 and 18 passed on 28 December, before `0119`. |
| API suite as the restricted runtime role on a freshly migrated database | 34 of 34 on PostgreSQL 17.12 |
| API and web tests | 1,245 and 1,216 passed |
| Opt-in local suites: account deletion, user directory, trial usage, six earlier migration suites | Pass |
| Type-check, lint, production builds, Lambda bundle smoke check | Pass |
| Production dependency audit | No known vulnerabilities. The full audit reports five moderate and one high in development dependencies. |
| OpenTofu 1.12.1 format, validate and mocked plans | Staging 6 of 6, production 1 of 1 |
| GitHub workflows (`actionlint`) | Pass |
| Browser journey with a stand-in for Supabase Auth: sign-in, onboarding, 21 pages, agenda and calendar, invitation, access removal, account deletion | Pass |

The stand-in replaces Supabase Auth and sends no email. Supabase's own roles,
pooler, TLS and Auth behaviour are covered only by the hosted rehearsal.

The Lambda bundle, OpenTofu, `actionlint` and browser journey results date from
28 December and have not been rerun since the changes of 29 December.

## Defects fixed during integration

- Someone invited to a task inside a project or paper could accept and then got
  "Task not found". (`0119`)
- Note creators control membership. A note invitee can open a shared note in an
  active project or paper through the note link. (`0120`)
- Task creators can revoke direct shares from the UI and control task transfers.
  Direct shares survive removal from the parent project.

- Deleting an account that had a paper, submission or assignment failed after
  access was already disabled, which locked the person out. (`0118`)
- An ordinary paper collaborator could take over a paper by moving it into a
  project they own. (`0118` and the API)
- The runtime role could delete unused global reference values. (`0118`)
- Accepting an invitation succeeded but the page then said the invitation was
  unavailable.
- An account sharing its email with another by letter case is now refused
  before deletion starts. Deadlocks and unavailable senders return clear
  client errors.

A free hosted rehearsal is assessed in the
[zero-cost staging assessment](zero-cost-staging-assessment.md).

## Open gates

| Gate | Needed |
| --- | --- |
| Hosted staging | Approve accounts, window and spending, then follow the [staging plan](staging-provisioning-approval.md) |
| Production database parity | PostgreSQL is 17.6 (Supabase project metadata, 29 December 2026). Both ledger tables exist, but their contents are unread. See [Production ledger check](#production-ledger-check). |
| Coordinated release | Approve a quiet window. Schema and application must ship together. See the [database runbook](database-release.md). |
| Email | Auth SMTP is off and SES is in its sandbox |
| Capacity and alerts | Lambda concurrency is 10. Alert recipients and a backup responder are unconfirmed. |
| Recovery | Point-in-time recovery is off. A timed hosted restore is outstanding. |
| Ethics | Phase 4 approval and Research Data Steward sign-off for participant materials |
| Trial cohort | Definition and analytics permission from the trial owner |
| Independent reviews | Security test and WCAG 2.2 AA review |
| Repository rules | `main` has no required checks or reviews |

## Known limitations

- Automated accessibility checks on five pages found one rule failing: small
  sidebar and calendar labels have a contrast of 3.39 to 1 where 4.5 to 1 is
  required. Left for the separate branding work.
- Development-only packages have 6 advisories: 1 high and 5 moderate, down from
  54 with 8 critical. None ship to production. The high one is `parse5`, used by
  jsdom 25 to parse markup from our own tests. jsdom 27 and later clear it but
  break the outside-click tests. The rest are `esbuild` under drizzle-kit, and
  `glob` and `minimatch` under the Nest CLI, Jest and ESLint, which read only
  repository-controlled input.
- The deploy workflow builds in a job without cloud credentials and deploys in
  one that runs no packages. This stops a compromised build tool from taking
  the AWS role. It does not stop one from altering the Lambda package itself.
  The first run on `main` exercises packaging. Follow the
  [coordinated release](database-release.md#coordinated-trial-release)
  to hold Amplify and attest to database verification before API deployment.
- `docker-compose.yml` stays on PostgreSQL 16, because changing it would stop
  existing local database volumes from starting.
- `apps/web/openapi.json` omits many current endpoints, as it does on `main`.
- Migrations have no down scripts. Invitation links stop working if the
  application is rolled back without a forward fix.

## Production ledger check

Production's dashboard shows a Supabase migration history ending at
`ethics_application_data_sharing`, which corresponds to `0112`. The release
runner reads a different table, `drizzle.__drizzle_migrations`. If that table is
missing, `db:plan` and `db:migrate` stop and ask for reconciliation, so settle
this before booking the release window.

On 29 December 2026 the first query below returned version 17.6 and found both
tables. The other two have not been run.

Use the Supabase dashboard's SQL editor. Do not use
`supabase db query --linked` or `supabase migration list` without a database
password: before running anything, the CLI creates or refreshes a temporary
write-capable role, `cli_login_postgres`, in the target database.

These statements only read migration metadata. Run each `SELECT` between
`BEGIN TRANSACTION READ ONLY;` and `COMMIT;`:

```sql
SELECT current_setting('server_version') AS version,
       to_regclass('drizzle.__drizzle_migrations') AS drizzle_ledger,
       to_regclass('supabase_migrations.schema_migrations') AS supabase_ledger;

-- If drizzle_ledger is not null:
SELECT created_at, hash FROM drizzle.__drizzle_migrations ORDER BY created_at;

-- If supabase_ledger is not null:
SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version;
```

A matching ledger proves which migrations were recorded. It does not prove that
columns, grants and policies are unchanged, which needs a schema-only comparison.
