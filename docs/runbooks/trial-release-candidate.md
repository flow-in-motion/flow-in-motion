# Trial release candidate: readiness on 28 December 2026

Branch `trial/integration-rc`, local only. Engineering target: 15 January 2027.
Validation trial: 18 January 2027.

The candidate is verified on a developer machine with synthetic data. It has
not run on hosted infrastructure, and nothing has been pushed, deployed or
provisioned. The open gates below decide whether the trial can start.

## Verified locally

| Check | Result |
| --- | --- |
| Migration gate (`db:ci`): clean install, 103 migrations, upgrade from `0112` with older synthetic rows, rollback, drift, row security, invitation and deletion races | Pass on PostgreSQL 15, 16, 17 and 18. CI uses 16. |
| API suite as the restricted runtime role on a freshly migrated database | 19 of 19 on each version |
| API and web tests | 1,245 and 1,215 passed |
| Opt-in local suites: account deletion, user directory, trial usage, six earlier migration suites | Pass |
| Type-check, lint, production builds, Lambda bundle smoke check | Pass |
| Production dependency audit | No known vulnerabilities |
| OpenTofu 1.12.1 format, validate and mocked plans | Staging 6 of 6, production 1 of 1 |
| GitHub workflows (`actionlint`) | Pass |
| Browser journey with a stand-in for Supabase Auth: sign-in, onboarding, 21 pages, agenda and calendar, invitation, access removal, account deletion | Pass |

The stand-in replaces Supabase Auth and sends no email. Supabase's own roles,
pooler, TLS and Auth behaviour are covered only by the hosted rehearsal.

## Defects fixed during integration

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

## Open gates

| Gate | Needed |
| --- | --- |
| Hosted staging | Approve accounts, window and spending, then follow the [staging plan](staging-provisioning-approval.md) |
| Production database parity | Record the PostgreSQL major version and the migration ledger with `db:plan`. The rehearsed baseline is `0112`. |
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
- Development-only packages have 54 advisories, 8 critical, in test, lint and
  build tools. None ship to production.
- `apps/web/openapi.json` omits many current endpoints, as it does on `main`.
- Migrations have no down scripts. Invitation links stop working if the
  application is rolled back without a forward fix.
