# 18 January 2027 validation trial

The January priorities below come from Denise’s [Flow feature list for prioritisingV01.xlsx](https://mail.google.com/mail/u/#all/1a295bdb3ff4c32e). The cohort and release decisions remain open.

| Feature | Requirement and current readiness |
| --- | --- |
| #1 Ethics content | Sign-up and Settings have approval-gated placements for participant information, consent, privacy and terms. Publication needs Phase 4 ethics approval and Research Data Steward sign-off. |
| #8 Adoption and retention | The private aggregate report shows weekly use, feature use and return rates at Weeks 4, 8 and 12 for synthetic first-join cohorts. Auth registration counts, the approved cohort definition and any need for an identifiable follow-up view remain open. |
| #10 Dated activity | Dashboard and calendar share dated tasks, paper next steps, review and HDR exam deadlines, note follow-ups and conferences. Items show a type icon. The paginated sources require a complete read or show a retryable failure. |
| #44 Security and accessibility | Independent security testing and a WCAG 2.2 AA review are outstanding before launch. |

## Participant materials

The trial materials appear as a closed **Trial participant materials** disclosure below the sign-up form and as a card under **Settings → Account & security**. Each document opens in a new tab, and both placements state that research is optional and that creating an account is not agreement to take part; that wording needs ethics sign-off with the materials. Both placements are inactive until `apps/web/src/data/trial-participant-materials.ts` contains links to the approved set. Existing account Terms and Privacy Policy links remain available at sign-up.

Before enabling it, obtain the Phase 4 ethics-approved participant information, consent, privacy and terms materials and the Research Data Steward’s sign-off. Record the versions, approval dates and publishing restrictions. Confirm whether an ethics information document should also appear and whether approved destinations are suitable for signed-out access.

Record approved link destinations in the release record. Verify the same materials in a signed-out synthetic sign-up session and a signed-in synthetic Settings session, including keyboard navigation and accessible document reading order. Before inviting participants, confirm the approved consent process, who verifies consent and how withdrawals are handled. The placements provide materials for reading, with consent handled through the approved process. Also confirm that the account Terms and Privacy Policy acceptance at sign-up does not itself cover research participation.

## Independent review handoff

Record the exact candidate commit, target environment, migration state and feature configuration in the review brief. Provide synthetic fixtures and temporary reviewer accounts through the approved access channel. Use distinct workspace owners and a user with only the project collaboration grant. Include private and shared records, and verify the expected visibility from each role. Keep participant data and credentials out of the evidence bundle.

For the security review, focus on account and invitation flows, session expiry, workspace switching, tenant and collaborator isolation, private activity and calendar records, private analytics access, data export, and transaction-scoped database identity. Use the [access model ADR](../adr/ADR-003-single-tenant-project-scoped-access.md) for context and the current policies under `database/migrations/sql` for deployed-state verification. Record API-level and database-level evidence separately. The opt-in Supabase pooler spec requires an authorized test target. The existing `scripts/test-rls.sh` contains environment-specific fixtures that must be replaced with synthetic IDs before any run.

For the independent WCAG 2.2 AA review, cover signed-out onboarding and trial materials, dashboard and calendar, dialogs, and the private analytics output. Check keyboard order and visible focus, skip-link behavior, dialog focus restoration, screen-reader announcements, colour contrast, and reflow at narrow widths and zoom. Record browser, assistive technology, viewport and reproducible steps for each finding.

For both reviews, record findings, severity, owner and retest evidence against the reviewed candidate. The trial release decision needs approved materials and consent handling, permission for any trial analytics use, and disposition of findings from both independent reviews.

## Local checks

Run from the repository root using the versions pinned by `.node-version` and `package.json`.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm type-check
corepack pnpm --filter @research-tracker/api test
corepack pnpm --filter @research-tracker/web test
corepack pnpm --filter @research-tracker/web build
node --test database/migrations/scripts/usage-report.test.mjs database/migrations/scripts/trial-usage.test.mjs
```

Set `TRIAL_USAGE_TEST_POSTGRES_PORT` to the dedicated loopback PostgreSQL port to include the analytics integration check.

## Synthetic rehearsal

Create two workspaces. In the first, add more records than one list page, including a project start and target date, a paper follow-up, a task deadline, a standalone calendar event and a private review due around 18 January 2027. Give a user from the second workspace access to one project only. Compare the dashboard agenda with the calendar for the same dates. Check that the permitted activity appears in each place and that private review details stay with the owner.

Include a dated record beyond the former 5,000-record limit. Then simulate a failed intermediate page and confirm that both surfaces show a load failure and offer a retry. A view is complete only when every required source has loaded.

For the analytics rehearsal, use existing events from synthetic accounts. Include a new workspace member with no activity, returns at Weeks 1, 4, 8 and 12, an immature cohort, and multiple uses of one feature by the same person. Compare the counts with the report definitions, including the difference between zero returns and an unobserved week. Verify the workspace-to-trial mapping and Auth registration approval separately before using participant data. See [Private workspace analytics for the trial](private-trial-analytics.md).
