# Flow in Motion | January staging engineering notes

**30 December 2026 · Review branch · Synthetic data only**

This review covers changes since `main` (`7f965d3`) from the verified `trial/hosted-staging` candidate (`6ee3e73`) and the review branch's explicit analytics pause. The engineering target is 15 January 2027 and the proposed validation trial starts 18 January. **Hosted verification is pending.** The Supabase Free project quota is exhausted for the current owner. Render access and the approved deployment source still need confirmation. Public code review and private staging deployment are separate decisions.

## Product changes

| Area | Behaviour to check |
| --- | --- |
| Dated activity (#10) | Dashboard → **Research agenda** opens a monthly list. Calendar uses the same dated records and keeps its own filter. Check scheduled and due work, note follow-ups, conference dates, reviews, examinations, supervision, funding, service and ethics milestones. Type icons and links help identify the source. |
| Invitations and sharing | Acceptance shows a confirmation. Task and note recipients can open the invited item in an active private project or paper with no access to the parent or adjacent work. Creators manage membership and control transfers. Task creators can revoke pending invitation links or remove accepted direct access from the roster. Direct task shares survive removal from a parent project. Controls to add new task and note shares remain hidden. Making a task or note private removes members and closes links. Sharing again requires fresh invitations. |
| Papers and funding | Only the paper owner or current project owner can move a paper to another project. Collaborators can still make it independent. Project membership alone grants no access to funding linked through a paper. |
| Accessibility (#44) | Sidebar and top navigation layouts include a keyboard skip link and labelled navigation. Some small sidebar and calendar labels measured 3.39 to 1 against a 4.5 to 1 contrast target. Independent WCAG 2.2 AA and security reviews remain open. |

### Participant materials and reporting

The consent branch change (`0b49fe4`, #1) is in the base. The proposed disclosure beneath sign-up and card in **Settings → Account & security** stay hidden while [the materials setting](../../apps/web/src/data/trial-participant-materials.ts) is null. They provide reading links only. Publishing requires approved document versions and destinations, Phase 4 ethics approval and Research Data Steward sign-off. Confirm who checks consent, handles withdrawals and tests signed-in and signed-out access.

The [synthetic preview](../analytics/synthetic-trial-analytics-preview.md) illustrates #8 with invented values. The review branch disables browser usage tracking, analytics event ingestion, live summary access, and scheduled usage snapshots. The [private aggregate export design](../runbooks/private-trial-analytics.md) counts first workspace joins, weekly active members, distinct feature users and events. Return rates use all first joiners in the cohort, including inactive members. Weeks start on Monday in Sydney. The report shows a rate for Weeks 1, 4, 8 and 12 only after each week ends. Zero means the whole week passed without a return.

Workspace membership cannot establish enrolment or consent. The export lacks Auth registration counts and a trial roster filter. Before real reporting, agree on sign-up and cohort definitions, workspace mapping, date range, audience and analytics permissions. Review small groups for disclosure risk. Any identifiable follow-up needs separate approval.

## Engineering changes

- **Calendar data.** The [page reader](../../apps/web/src/api/calendar-records.ts) requests up to 100 rows per page for six sources. It checks totals, page sizes and duplicate IDs before displaying results. Tests cover a deadline beyond 5,000 rows and retry after an incomplete read.
- **Access and deletion.** The API checks current account status on authenticated requests, limits directory search to collaborators and saved contacts, and redacts invitation tokens and query strings in request logs. Account deletion requires a password check within five minutes. It refuses ambiguous email matches and handles accounts with paper history. Access stops at the pending state. Operators can [resume interrupted deletion](../runbooks/resume-account-deletion.md).
- **Database.** Migrations `0113`–`0120` tighten runtime privileges and row policies, bind invitations to their targets, clean up invitations on deletion, protect paper history and support direct task and note access under private parents. The runner checks the recorded migration history, locks the target and commits pending SQL and ledger rows in one transaction.
- **Delivery and operations.** CI uses PostgreSQL 17. The proposed backend workflow builds without cloud credentials and restricts automatic deployment to successful CI for a push to the repository's `main`. The default branch's existing workflow listens for CI on `main`. External preview settings must be verified separately before publication. Repository changes include isolated staging infrastructure, [frontend response headers](../runbooks/amplify-frontend-headers.md) and [API and cleanup alarms](../runbooks/production-alerts.md). Live configuration and alert receipt require separate verification.
- **Reviewer deployment.** The selected design serves the web app and API on one Render Free origin behind a site passphrase. It uses a separate Supabase Free project and preconfirmed synthetic identities, with public signups, anonymous Auth and outbound email disabled. QA checks the deployed SHA, gate access, Auth project binding, user permissions, invitation lifecycle, dashboard, calendar, account deletion and read-only migration parity. The paired browser exercises a bounded dashboard retry. Warm readiness checks use three serial requests. [Hosted QA runbook](../runbooks/hosted-reviewer-qa.md)

## Verification record

The [release candidate record](../runbooks/trial-release-candidate.md) documents prior local runs with synthetic data. Only the recorded hosted check results for the deployed SHA can close the hosted gate.

| Evidence | Recorded outcome |
| --- | --- |
| PostgreSQL 17 | Clean install of 105 migrations through `0120`, upgrade from `0112`, rollback, drift, row security and concurrent invitation and deletion checks passed. Restricted-role API suite passed 34/34 with simulated Auth. |
| Application | 1,245 API and 1,216 web tests passed. Type checks, lint and builds passed. The production dependency audit reported no known vulnerabilities. Six development advisories remain, one high and five moderate. |
| Earlier checks on 28 December | Browser journey with simulated Auth, Lambda bundle smoke test, workflow lint and mocked infrastructure plans passed. The plans covered six staging cases and one production case. These checks predate the 29 December changes. |
| This QA worktree | The API and staging frontend built locally. Nine guard, readiness and loopback staging smoke tests passed. The independent PostgreSQL 17.12 run verified 105 migrations and 34 API workflow tests. The hosted Auth-link flow was checked against a local mock. |
| Final review changes | Nine focused API tests and 21 web tests passed. They cover the disabled analytics endpoints, archive cleanup without usage snapshots, the reviewer menu, and sign-up confirmation behaviour. Web and API type checks passed. |

## Free-tier limits

Render can sleep and opportunistically restart. Supabase Free can pause and does not include managed backups. The automated suite measures wake-up, database readiness and browser retry. Production capacity, managed restore, alert delivery and AWS-specific deployment and SES behavior require separate evidence. The no-send Auth drill tests token creation and use. Email delivery, inbox receipt and password change remain outside this staging scope.

## Before release

1. **Approve and rehearse the isolated reviewer target.** Confirm Supabase project eligibility, a no-card Render workspace, and an authorized private source destination. Pin the deployment revision, obtain Codex4's migration and fixture evidence, and run the [automated staging gate](../runbooks/hosted-reviewer-qa.md) before sharing reviewer access.
2. **Resolve operational gaps for the trial.** Approve a mail sender and test mailbox before separately verifying confirmation and recovery email. Confirm alert receipt and backup coverage, time a restore, and validate capacity against expected trial traffic in an approved environment. Complete the [infrastructure checks](../runbooks/trial-infrastructure-readiness.md) and obtain [trial approvals and independent reviews](../runbooks/january-validation-trial-readiness.md).
3. **Coordinate deployment.** Reconcile both production migration ledgers and compare the schema with the rehearsed baseline. Confirm a recovery point, release owner, repository protections and an approved quiet window. Follow the [database release runbook](../runbooks/database-release.md) to apply and verify the schema, then release the API and web app together. Mixed versions break invitations and can break task lists. There are no down migrations. An app-only rollback leaves invitation links unavailable until a forward fix.
