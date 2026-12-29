# Database release runbook

## Trial gate for 15 January 2027

CI applies migrations only to a job-scoped PostgreSQL 17 service with
synthetic credentials. That matches production's major version. The
CI-triggered backend deployment waits for this check. Enabling production
migration automation requires verified production parity and explicit
deployment authorization.

## Developer and CI verification

For application development, follow the [local setup](../../README.md#local-development-setup).
For the migration gate, start a fresh PostgreSQL 17 cluster bound to
`127.0.0.1` with no Flow in Motion or Supabase roles. Use a disposable
admin account that can create databases and roles. Supply its URL in
`FLOW_DB_CI_ADMIN_URL`, pointing to the cluster's `postgres` database, and run:

~~~sh
corepack pnpm --filter @research-tracker/migrations db:ci
~~~

The gate creates two uniquely named databases and removes them and their
roles on exit. It checks clean bootstrap, rehearsal rollback, full migration,
a repeat apply, an upgrade with synthetic data, failure rollback, concurrent
apply, drift detection and catalog and runtime security. It never loads the
root `.env` file. On a failure, stop the disposable PostgreSQL service after
collecting the failing migration tag or security assertion.

After `db:ci`, CI also runs the API against a freshly migrated database as the
restricted runtime role, with Supabase Auth stubbed. To run it locally on the
same kind of disposable cluster:

~~~sh
FLOW_E2E_ADMIN_URL=postgresql://<admin>:<password>@127.0.0.1:<port>/postgres \
  corepack pnpm --filter @research-tracker/api test:e2e
~~~

For a configured target, use these commands from the repository root:

| Command (prefix with `corepack pnpm --filter @research-tracker/migrations`) | Purpose |
| --- | --- |
| `db:plan` | Read the target's ledger, validate the journal prefix and list pending migrations. |
| `db:dry-run` | Rehearse pending SQL in a transaction and roll it back on a disposable loopback target. |
| `db:migrate` | Acquire the migration lock and commit pending SQL and ledger entries in one transaction. |
| `db:verify` | Read-only verification for a fully migrated target. |
| `db:verify --empty` | Also require application data tables to be empty. |

Use a direct PostgreSQL or session-pooler connection with the migration role.
The API uses its separate runtime role. CI uses local provider role stand-ins.
A hosted staging rehearsal also needs the provider's actual roles, schema
ownership, extensions, TLS and connection modes.

## Prepare and approve a release

1. Review SQL in journal order from the intended release commit. Append
   migrations and retain committed SQL and timestamps. Identify lock-heavy
   DDL, backfills and changes that require coordinated application rollout.
   Use an expand-and-contract sequence where old and new app versions overlap.
2. Collect authorized read-only production evidence using `db:plan` and an
   application schema-only export. Compare the observed ledger prefix, table
   and function ownership, grants, RLS policies and extensions with a
   disposable build at the recorded baseline. Confirm PostgreSQL major version
   and provider-specific behavior. Keep real rows and credentials outside
   test systems and release artifacts.
3. Rehearse the release commit on isolated staging using that baseline and
   representative synthetic rows. Record the before and after ledger, catalog
   verification, application health and authenticated smoke results. Check
   lock and backfill timings where relevant.
4. Record the target, commit, pending tags, parity evidence, staging results,
   backup or recovery point, restore evidence, and release owner before
   requesting deployment authorization. Infrastructure owns target isolation,
   backups and alarms. Security reviews role grants and RLS with the database
   owner.
5. Once parity and authorization are recorded, the release owner applies the
   approved SQL and runs `db:verify` and the application smoke checks. Hold
   the merge of any application change that depends on the new schema until
   these guard checks pass, because successful main CI triggers backend
   deployment. Use a protected release environment, session credentials and
   per-target concurrency for any later production migration automation.

The active history intentionally jumps from migration 0016 to 0033. The
pre-reset archive is outside the active journal. A missing entry, unexpected
timestamp, unknown checksum, extra row, or a populated schema with no ledger
requires reconciliation before proceeding. Compare the deployed revision and
schema artifacts with the archived history first. Keep production ledger
changes out of any reconciliation until separately reviewed and approved.

## Trial release: migrations 0113 to 0120

These eight migrations restrict runtime grants, scope roster and invitation
changes to resource managers, align funding with paper access, clean up
invitations during account deletion, bind invitation acceptance to the exact
link, protect paper ownership and change history, and let task and note invitees
open shared records in active projects or papers they cannot read.

**The application and these migrations must ship together.** Results from
running each combination on synthetic data:

| Combination | Result |
| --- | --- |
| Released application, new schema | Opening or accepting any invitation link returns a server error. The other released features exercised kept working. |
| Released application with the `fix/task-invitation-access` hotfix, new schema | Task and note lists and detail pages can fail because `0117` withdraws the parent lookup functions used by the hotfix. |
| New application, released schema | Invitation links and task and note pages that check their parents fail because the database functions introduced in `0117`, `0119` and `0120` are missing. |
| New application, new schema | All workflows pass. Links sent before the release stay valid. |

Use this order in an agreed quiet window:

1. Confirm the recorded ledger ends at the expected baseline using `db:plan`.
   The rehearsed baseline is `0112_ethics_application_data_sharing`.
2. Run these read-only checks before the window:

   ~~~sql
   -- Accounts whose emails differ only by case. Deletion is refused for them.
   SELECT count(*) FROM (
     SELECT lower(email) FROM users GROUP BY 1 HAVING count(*) > 1
   ) duplicates;
   -- Deletions already waiting for an operator.
   SELECT count(*) FROM users WHERE status = 'deletion_pending';
   ~~~

   Resolve duplicates through a reviewed change before the release.
3. Apply the migrations, run `db:verify`, then deploy the API and the web
   application at once. Invitation links are unavailable between those steps.
4. Check that a synthetic invitation can be opened and accepted, and that a
   synthetic account with a paper can be deleted.

Successful CI on `main` starts the backend deployment and does not apply
migrations. Merge only inside the window, after step 3's `db:verify` passes.

An application rollback leaves invitation links unavailable until a forward
fix. The migrations have no down scripts.

Behaviour to announce to trial users:

- Making a task or note private removes its members and closes its links.
- A direct task share survives project membership removal. The task creator
  can revoke it from the task’s access panel.
- The task creator controls which project or paper the task is linked to.
- Only a paper's owner, or the owner of its current project, can move it into
  another project. Collaborators can still make it independent.
- Project membership alone no longer shows funding linked through a paper.

## Failure and recovery

- A SQL or lock failure rolls back the pending batch. Resolve the reported
  error, check `db:plan`, and rerun through the same release gate.
- If a connection breaks near commit, check target health and `db:plan`
  before retrying. The ledger determines which batch committed.
- If the batch committed but post-migration verification or smoke checks
  fail, halt the application rollout and preserve diagnostic evidence.
  Choose a reviewed forward fix, an application rollback if compatible, or
  the agreed restore procedure when required. Record updated verification
  before resuming.
