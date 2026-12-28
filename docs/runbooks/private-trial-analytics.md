# Private workspace analytics for the trial

Run the aggregate report from `database/migrations` using the existing authorized migration database credentials. Supply the workspace IDs approved for the trial and use a dedicated private output directory. Repeat `--workspace` for each participating workspace.

```sh
pnpm analytics:report --aggregate-only --workspace <workspace-uuid> --from 2027-01-01 --through 2027-01-31 --out <private-output-directory>
```

The dates above are an example. For a rolling range, use `--days 30` in place of `--from` and `--through`. To report across the platform, supply `--all-workspaces` in place of the workspace list when that scope is approved. The export writes `trial-summary.html` and CSVs for weekly activity, feature usage, and cohort retention. Keep them in the approved private location. Small counts can disclose participation to readers who already know the cohort.

- **First workspace joins** count linked app accounts by the date of their first completed workspace join within the selected scope. This measures onboarding and is the basis for the retention cohorts.
- **Weekly activity** counts unique members with a page visit or tracked product action after they joined a selected workspace. Weeks start Monday in Australia/Sydney. The first and last week can cover fewer days, and the current day runs through the generation time.
- **Feature usage** reports both unique users and event counts per known page section or existing product action. Tracked actions include creating a project, paper, task, note, or conference entry and completing a task. Older uncategorized page records appear in their own bucket.
- **Retention** divides the number of returning members by the size of their first-join cohort. Week 1 is the calendar week after the join week. Weeks 4, 8 and 12 start that many Mondays later. Each interval becomes reportable once its entire return week is observed. An observed week with no returning members shows zero. An extended report end date can include later cohorts as well as let earlier cohorts mature.

The report uses stored memberships and events. Account or workspace deletions and gaps in event capture can affect historical counts. The existing detailed export remains available under `pnpm analytics:report`, with `--deidentified` to replace participant names with stable codes.

## Verify the trial cohort before running the report

Denise’s roadmap asks for a private view of sign-ups, weekly use, feature use, and who is still active after 4, 8 and 12 weeks. The report validates aggregate counts and rates with synthetic cohorts. Denise still needs to confirm the cohort definition and whether the wording calls for an individual follow-up view, which would also need approval for who can see it and which identifiers it may show.

The workspace export includes all eligible linked members of the selected workspaces and deduplicates accounts across them. Existing memberships record workspace access and join time. They provide no trial enrollment or consent status. Treat the current output as workspace analytics and keep it out of real trial reporting until the cohort is confirmed. Use report dates to bound activity. Within a shared workspace, dates alone cannot distinguish participants from other members.

For a mixed workspace, obtain an approved cohort source and matching rules from the trial owner before running participant-level reporting. Restrict both enrollment and activity to that approved cohort. Keep roster matching inside the approved environment and release only aggregate output to authorized readers. The current export has no roster input and cannot make that distinction.

## Auth account registrations

The application sends account creation to Supabase Auth. Its existing user records carry `created_at` and account confirmation fields. An authorized Auth administrator can obtain aggregate counts from those existing fields without new tracking. The export currently queries the application tables with the migration connection. Keep Auth permissions out of that path. Prefer an authorized, read-only aggregate query in the Auth project that returns period and count only. A separate server-side Admin API also exists, with paginated results and broader account visibility. [Supabase Auth users](https://supabase.com/docs/guides/auth/users) · [User data access](https://supabase.com/docs/guides/auth/managing-user-data) · [Admin listUsers](https://supabase.com/docs/reference/javascript/auth-admin-listusers)

Agree whether the metric means Auth accounts created, accounts confirmed, or self-service registrations, and how staff, synthetic, invited, anonymous, and deleted accounts are treated. A date-filtered Auth count is project-wide. It qualifies as trial-level only with an approved trial-exclusive Auth project or an approved way to attribute registrations to the cohort. Joining through existing workspace memberships can count registration timestamps for later-identified members, with no attribution for registrations that never join. Record that limitation if using such a match.

Before obtaining actual counts, confirm the approved Auth project, cohort attribution, date window, and authorized operator. Share only the approved aggregate output. The current report contains no Auth registration counts.
