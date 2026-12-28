# Staging provisioning and operational readiness approval

Prepared 28 December 2026 for the 15 January 2027 trial readiness decision. The six-month validation trial targets 150+ researchers. This proposal funds and tests a separate staging environment before any production rollout decision. The provisioning and test steps below are pending approval.

## Approval requested

Approve one dedicated AWS staging account with resources in Sydney, one Sydney Supabase Micro project in the existing Flow in Motion Pro organization, the staging web/API stack, and one temporary synthetic-only Supabase restore target for up to 24 hours. Set a **US$20 incremental monthly planning ceiling** and a **US$10 AWS staging budget alert**. The expected first month is about **US$13.41 before tax and credits**, including the restore. A separate Supabase organization or a paid SMTP plan requires a revised cost decision. A budget alert reports spend and does not enforce a hard cap.

Confirm the staging AWS account, approved sending domain, SMTP provider, operations mailbox and backup responder before enabling outbound tests. **Muaz** is the primary technical responder. **Hamza** coordinates and escalates. The backup technical responder and operations mailbox are pending. Only authorized operators handle AWS and Supabase administration. Testers receive staging application accounts. The existing Supabase Pro organization's operator roles can span its projects. Use separate project credentials and keep staging testers out of organization administration. If separate console administration is required, approve the separate organization option below. [Supabase access control](https://supabase.com/docs/guides/platform/access-control)

Proposed checkpoints are 7 January for approvals and the combined revision, 12 January for staging and restore evidence, and 15 January for the go/no-go review. Schedule provisioning early enough for a daily backup after seeding. If a gate misses its checkpoint, record the owner and a revised date before inviting trial users.

## Exact resource inventory

| Owner | Proposed resource and configuration |
| --- | --- |
| AWS account administrator | One staging-only AWS account ID, to be confirmed, with short-lived operator access and no production role assumption. Use `ap-southeast-2` for regional resources. |
| AWS staging bootstrap | S3 bucket `flow-in-motion-staging-opentofu-state-<staging-account-id>`, state key `flow-in-motion/staging/opentofu.tfstate` and S3 lock object. Enable versioning, encryption and public access blocking. Create Secrets Manager entry `flow-in-motion/staging/api-database` with staging runtime credentials and the Supabase CA. Set up a US$10 monthly alert-only AWS budget `flow-in-motion-staging-monthly` with 50%, 80% and 100% actual and 100% forecast notifications. Confirm the destination and its verification status with Muaz before relying on those notifications. |
| OpenTofu staging root | Lambda `flow-in-motion-staging-api`, Node.js 24 on arm64, 1 GiB, 25-second timeout, on-demand and initially unreserved. One scoped execution role and its inline policy. HTTP API `flow-in-motion-staging-api-http-api`, one Lambda integration, `$default` stage and route, one invocation permission, and CORS for the exact staging frontend origin. Start at 5 requests/sec and burst 10. |
| Monitoring | Two CloudWatch log groups, `/aws/lambda/flow-in-motion-staging-api` and `/aws/apigateway/flow-in-motion-staging-api-http-api`, with 14-day retention. Three standard alarms for API 5xx, Lambda errors and Lambda throttles. Include a staging-only OpenTofu change before the saved plan to add SNS topic `flow-in-motion-staging-operations`, its approved email subscription, and ALARM and OK actions for those three alarms. The current staging root already creates the logs and alarms. |
| Frontend | One static Amplify Hosting app `flow-in-motion-staging-web` in the staging account, with a `trial` branch and its managed HTTPS hostname. Upload the reviewed local Vite build and set the SPA fallback. Set the build's API endpoint, Supabase project URL and public client key to staging values. Use a staging-specific frontend security policy with exact staging connect origins. Record the assigned URL before finalizing CORS and Auth redirects. |
| Database and Auth | One isolated Supabase Sydney Micro project `flow-in-motion-staging` with 1 GiB memory, the included 8 GB disk, its own Auth issuer, keys and database roles, and daily backups with seven-day retention. Bootstrap and migrate over the session pooler on port 5432. The API uses the transaction pooler on port 6543, `verify-full` and runtime project verification. During the restore exercise, use a temporary Sydney Micro project `flow-in-motion-staging-restore` sourced only from the staging project's synthetic backup. |
| Optional staging email only | One approved transactional mail account or stream and one verified staging sending domain. SES would use one separate Sydney staging identity and distinct SMTP credentials. Resend would use one sending key and domain. Postmark would use one transactional stream and SMTP token. Approve exactly one route. |

The proposed staging baseline has no scheduled cleanup, VPC or NAT gateway, provisioned concurrency, custom web domain, GitHub deploy role, or extra database add-ons. The Amplify web build is uploaded manually from the exact reviewed revision. The deployed API has no application SES permission, and Supabase owns the separate Auth SMTP route. [Staging operator runbook](isolated-staging.md) · [Amplify manual deployments](https://docs.aws.amazon.com/amplify/latest/userguide/manual-deploys.html)

## Cost estimate in USD

Estimates dated 28 December 2026 use Sydney public on-demand rates, 31 days, 100,000 API calls at 0.5 seconds average billed duration and 1 GiB, 1 GB logs ingested, 1 GB scanned, 0.5 GB-month retained logs, 5 GB frontend download and 0.1 GB frontend storage. They assume manual hosting deployment, no free-tier credits for the main workload, and usage within Supabase Pro's included disk, egress and Auth quotas. Taxes, vendor credits and existing production charges are outside the estimate.

| Item | Estimated monthly increment |
| --- | ---: |
| Existing Pro organization, one additional Micro project at US$0.01344/hour | $10.00 |
| HTTP API at $1.29/million, arm64 Lambda at $0.0000133334/GB-second plus requests | $0.82 |
| Three standard alarms at $0.10 each, CloudWatch ingestion at $0.67/GB, retention and queries | $0.99 |
| One runtime secret at $0.40 plus up to 10,000 reads, S3 state and SNS email | $0.47 |
| Amplify static storage at $0.023/GB-month and download at $0.15/GB | $0.75 |
| Approved free SMTP trial or SES base sending for up to 500 messages | $0.00–$0.05 |
| **Expected recurring staging total** | **$13.03–$13.08** |
| One Micro restore target for up to 24 hours | **+$0.33 once** |

Retaining staging at the modeled usage for all six months would cost about **US$79** including one restore. Review actuals after the first rehearsal and monthly thereafter. A separate Pro organization with a Micro project would add about US$25/month for Supabase instead of US$10, bringing the staging estimate to roughly **US$28/month**. A paid Resend Pro subscription adds US$20/month and Postmark Basic starts at US$15/month. Supabase PITR starts at US$100/month and needs a separate recovery-objectives and spending decision. [Supabase pricing](https://supabase.com/pricing) · [Supabase compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute) · [Sydney HTTP API rates](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/ap-southeast-2/index.json) · [Sydney Lambda rates](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSLambda/current/ap-southeast-2/index.json) · [Sydney CloudWatch rates](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-southeast-2/index.json) · [Amplify pricing](https://aws.amazon.com/amplify/pricing/) · [Secrets Manager pricing](https://aws.amazon.com/secrets-manager/pricing/) · [Amazon SNS pricing](https://aws.amazon.com/sns/pricing/) · [AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)

## Authentication and SMTP

Use `Flow in Motion Staging` as the sender name and `auth@<approved-staging-sending-domain>` as the verified sender. Confirm ownership and the DNS change boundary before requesting SPF, DKIM, DMARC and aligned return-path records. A change to the production DNS zone or production Auth takes separate approval. Set Supabase Auth Site URL to the real staging frontend and allow only the staging `/auth/confirm` and `/auth/callback` paths. Test the confirmation path with the app's URL-encoded `returnTo` query. The confirmation template must send `token_hash` and `type=signup` to `/auth/confirm`. The recovery template must send `token_hash` and `type=recovery` to `/auth/callback`. Check each actual link and SPA fallback. Keep the email/password provider enabled and restrict sign-up during the main rehearsal. Open signup only for the controlled email window. Disable link tracking and set the project email limit to 30/hour and the per-user minimum to 60 seconds. Cap the drill at 20 sends and keep SMTP credentials in the provider console and password manager. [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Auth redirects](https://supabase.com/docs/guides/auth/redirect-urls) · [Auth templates](https://supabase.com/docs/guides/auth/auth-email-templates)

| Option | Setup and decision |
| --- | --- |
| **Resend Free**, proposed for staging if the vendor and domain are approved | `smtp.resend.com:587` with STARTTLS, SMTP user `resend` and a sending API key limited to the approved domain where available. Published free limits are 3,000/month and 100/day. This covers the small external-mail drill. Treat 100/day as an onboarding constraint for a 150+ person trial. Use a paid tier or approved onboarding batches if chosen for the later production decision. [Resend SMTP](https://resend.com/docs/send-with-smtp) · [Resend pricing](https://resend.com/pricing) |
| **Amazon SES Sydney**, preferred long-term when AWS sending access is approved | `email-smtp.ap-southeast-2.amazonaws.com:587` with STARTTLS and staging-only SMTP credentials constrained to the approved sender. Base outbound email is US$0.10/1,000 plus applicable data or add-ons. Staging and production have separate SES region/account approvals. A sandbox test can reach verified test inboxes and does not establish general external delivery. Require approved external sending access and a synthetic receipt test before choosing SES for participant Auth. [SES pricing](https://aws.amazon.com/ses/pricing/) · [SES SMTP transport](https://docs.aws.amazon.com/ses/latest/dg/smtp-connect.html) · [SES sandbox limits](https://docs.aws.amazon.com/ses/latest/dg/request-production-access.html) |
| **Postmark**, alternate if already vendor-approved | `smtp.postmarkapp.com:587` with STARTTLS and a separate transactional stream SMTP token. The free developer plan allows 100/month. Basic starts at US$15/month for 10,000. Enable paid sending only with spending approval. [Postmark Supabase setup](https://postmarkapp.com/support/article/integrating-postmark-with-supabase-via-smtp) · [Postmark pricing](https://postmarkapp.com/pricing/) |

Use two approved, controlled inboxes on different domains to exercise signup confirmation and password recovery. Record provider acceptance, inbox arrival within two minutes, correct staging origin, successful single use, and successful sign-in with the changed password. Record bounce or rate-limit failures without storing message bodies, links or tokens. Restore staging's signup and outbound-mail restrictions when the window ends. Bulk fixtures use auto-confirmed staging identities without SMTP.

## Capacity and staging-only load test

Seed 300 synthetic Auth accounts across synthetic workspaces, about twice the trial's target cohort. Use staging-only account administration to auto-confirm fixture accounts and separate credential handling for the runner. Rotate distinct test users through the active groups. Stagger fixture sign-ins and keep the small confirmation and recovery drill separate. Use approval for the actual staging target and enforce an endpoint allowlist for the staging web, API and Auth issuer in the load runner before it sends any requests.

| Phase | Active synthetic users | API arrival rate and duration |
| --- | ---: | --- |
| Baseline | 10 | 60 requests/min for 10 minutes |
| Ramp | 25 | 150 requests/min for 10 minutes |
| Proposed peak | 50 | 300 requests/min for 10 minutes, then up to 30 minutes steady |
| Optional headroom | Up to 50 with a higher action rate | Up to 600 requests/min for 10 minutes after reviewing peak results |

Use the app's browser workflows to establish call mix and think times, then use a bounded arrival-rate runner such as k6 for the sustained API phases. Pair the load with browser checks of dashboard and project/task reads, search, work-time entries and synthetic task/note writes. Track the number and mix of resulting API requests, including browser preflights, separately from Auth and static assets. Check cross-workspace access and normal writes against the integrated authorization contract. These are proposed testing envelopes. Adjust them using actual request patterns, p95 Lambda duration, gateway response time, Supabase connection utilization and error rates.

300 and 600 requests/min correspond to 5 and 10 requests/sec. The default 5/sec throttle has limited burst margin at the first target. If needed, use a separately reviewed staging-only adjustment to about 6/sec with burst 10 for the 300/min phase. For 600/min, use approximately 12/sec with burst 20 only after the 300/min phase passes. Keep the runner bounded at the phase's intended rate. Use `ceil((target requests/sec × observed p95 Lambda duration in seconds + other concurrent demand) / 0.70)` as a conservative planning estimate with 30% spare capacity. At 1.5 seconds p95 with no other demands, allow **11 slots for 300/min** and **22 for 600/min**. Compare this estimate with the observed concurrency peak and duration. Keep function concurrency unreserved and avoid provisioned concurrency. If the quota is insufficient, pause the affected phase for a staging quota review. Check pooler headroom before increasing Lambda capacity because each warm environment can hold a database connection. [AWS Lambda concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html) · [HTTP API throttling](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-throttling.html)

Proposed pass criteria are API p95 at or below 2 seconds for reads and 3 seconds for writes in steady load, zero unexpected 429s and 5xx, zero Lambda throttles, and at least 30% headroom against the observed constraining capacity. Stop a phase on sustained errors, quota or connection pressure, exposure of a non-staging endpoint, or incorrect authorization. Record the load profile, request count, p50/p95/p99, error origins, CloudWatch and Supabase metadata, and observed concurrency before approving the next phase. Use 300/min as the initial acceptance target and document any change justified by the measurements. Record 600/min as passed, deferred, or failed and state the reason.

## Hosted rehearsal and evidence to sign off

1. Capture the approved account, cost ceiling, combined app/database commit, artifact hash, exact AWS and Supabase project identifiers, authorized operators and recipient coverage. Verify the state backend owner, staging-only permissions, secrets references and the complete saved plan. Confirm the resource manifest and approved changes before applying anything.
2. Use **Codex4's database release procedure** against the empty staging project. The integrated candidate has 103 active migrations through `0118_guard_paper_authority_and_history`. `db:ci` passes locally on PostgreSQL 15 to 18, including `db:verify` and `db:verify --empty`. Have Codex4 own bootstrap, migration plan review, authorized apply and empty-project verification on the combined revision. Record the ledger revision, verifier exit code and hosted provider parity evidence before seeding. Run plain `db:verify` once populated and after the restore.
3. Deploy the staging API and compiled static frontend. Check exact-origin CORS, liveness and readiness, anonymous denial, valid synthetic login and a representative create/read/update flow. Check application permissions across two synthetic workspaces and monitor metadata-only logs. Run the controlled Auth email drill and the staging-only load phases.
4. Confirm SNS and budget subscriptions and verify that the primary and backup can acknowledge. Use CloudWatch `SetAlarmState` to put the staging API 5xx alarm into ALARM during the approved drill. Use alarm history to capture the subsequent OK transition when CloudWatch reevaluates the metric. Record timestamps, alarm name, destination confirmation, delivery for each state and acknowledgment. Independently compare real metrics from the load phases. Propose that Muaz or the approved backup acknowledge within 15 minutes during the staffed drill. Hamza coordinates escalation when coverage is needed. Retain the separate pending production alert fix as a release gate. [CloudWatch alarm state testing](https://docs.aws.amazon.com/AmazonCloudWatch/latest/APIReference/API_SetAlarmState.html)
5. Create time-stamped synthetic markers before and after an eligible staging daily backup. Verify the source is the staging project and use the managed **Restore to a new project** option into the named temporary target. Record backup timestamp, restore start and completion, the recovered marker and the excluded post-backup marker. Verify the populated ledger and grants with Codex4, use clone-only credentials for connectivity and synthetic authorization checks, and reset custom role passwords as needed. Reconfigure only the clone's test settings. The database clone excludes Storage objects and project settings such as Auth and other external integrations. If the integrated app uses Storage, include a separate synthetic-object restore and compare checksums. Propose a recovery-point objective of at most 24 hours and a recovery-time objective of at most two hours for review. Record elapsed time and actual data age separately from the proposed objectives. [Supabase backup coverage](https://supabase.com/docs/guides/platform/backups) · [Restore to a new project](https://supabase.com/docs/guides/platform/clone-project)
6. Reconcile AWS and Supabase spend, review failures and mark the release gates. Return staging Auth to its restricted baseline. Revoke temporary test credentials and retire the temporary restore target within its approved window under explicit cleanup authorization. Keep the prior application artifact and migration compatibility record for rollback. Production SMTP, SNS, AWS quotas and deploy changes remain separate approval items.

## Read-only evidence and remaining decisions

| Area | Evidence available for approval |
| --- | --- |
| AWS production costs and budget | AWS Bills showed a US$0.00 grand total on the issued November bill and a US$0.00 pending December estimate. The live budget `flow-in-motion-aws-monthly` was healthy at US$30, with US$0.00 actual and a US$0.13 forecast when read. The console states new email recipients must verify their addresses. Confirm recipient verification and receipt as separate evidence. [AWS bills](https://us-east-1.console.aws.amazon.com/billing/home#/bills?year=2026&month=11) · [AWS budget](https://us-east-1.console.aws.amazon.com/costmanagement/home#/budgets/details?name=flow-in-motion-aws-monthly) |
| Supabase actual costs | The organization showed a single Pro/Micro production project. Its Billing table rendered row placeholders without amounts. Published compute prices support the incremental staging estimate. A closed invoice amount from the billing owner is still needed to reconcile actual spend. |
| Production authentication and alerts | Supabase production custom SMTP was confirmed off. The Sydney SES console confirmed sandbox status, 200 emails per 24 hours and one email per second. The production operations topic had no subscriptions in the 28 December audit follow-up. Public DNS has an SES SPF include and a DMARC monitoring policy `p=none` at the production domain. Verify the approved staging sender and mailbox separately. [Sydney SES account](https://ap-southeast-2.console.aws.amazon.com/ses/home?region=ap-southeast-2#/account) |
| Production IAM | Read-only IAM simulations used the exact database secret and four actions. The live GitHub deployment role allowed `DescribeSecret` and `UpdateSecret` and implicitly denied `GetSecretValue` and `PutSecretValue`. Both live Lambda runtime roles allowed `GetSecretValue` and implicitly denied the other three actions. The infrastructure branch removes the deployment role's direct `UpdateSecret` grant. Organization and resource-policy effects, and the post-deploy result of the proposed policy, remain open. [AWS IAM policy simulator](https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_testing-policies.html) |
| Live capacity and recovery | Production Sydney Lambda quota is 10. The CloudWatch query accepted the API and cleanup concurrency and throttle metrics, while the chart and export failed to return historical values. Supabase confirmed production PITR is off. The historical peak and throttle baseline and managed restore evidence remain open. Approval depends on staged results and agreed production margins. [Production PITR settings](https://supabase.com/dashboard/project/xetrfbjblunoygvenubw/database/backups/pitr) |
| Database release integration | The combined revision is verified locally on the integration branch. The hosted verifier output is pending. The database workstream owns production schema and ledger parity. |

Before provisioning, record approval of the staging AWS account, Supabase organization, spending ceiling, reviewer, window, combined commit and cleanup authority. Before the outbound drills, record approval of the sender, SMTP provider and operations mailbox. Confirm the backup responder before operational sign-off. Keep credential values and participant data outside the approval record.

## Zero-cost alternatives

Checked against published pricing on 29 December 2026. Nothing was provisioned.

| Option | Covers | Does not cover |
| --- | --- | --- |
| **Supabase local stack on GitHub Actions**. Standard runners are free for this public repository. | Real Supabase Auth, email templates with a test inbox, migrations on Supabase's PostgreSQL image, browser journeys | Lambda, pooler, delivery to real inboxes, capacity, managed restore |
| **Supabase Free project** in a separate Free organization | Hosted Auth, pooler, provider roles, migration and ledger verification | Backups are not included. Projects pause after a week idle and hold 500 MB. Built-in email sends 2 messages an hour, to organization members only. Load results would not represent production's compute. |
| **New AWS account on the Free account plan** | Lambda, HTTP API, alarms and Amplify with no charges while on the plan | Ends after six months or when credits run out. The plan is for new customers, and joining an AWS Organization converts it to a paid plan. |

Constraints to settle first:

- Each person can own or administer two active Free Supabase projects in total.
- Do not put staging in the production AWS account. It would share the Lambda
  concurrency of 10, and Amplify's free Basic plan pauses sites once the
  account's allowance is used.
- The managed restore drill has no free equivalent. A `pg_dump` restore proves
  the data can be rebuilt, but not Supabase's own recovery process.

Suggested order: the GitHub Actions rehearsal, then a Supabase Free project with
a new AWS Free plan account. Keep the paid Micro project for the restore drill.
At the hourly rate above, three days plus a 24-hour restore target is about
US$1.30, if spending is approved later.

Sources: [Supabase pricing](https://supabase.com/pricing) ·
[Supabase billing FAQ](https://supabase.com/docs/guides/platform/billing-faq) ·
[Built-in email limits](https://supabase.com/docs/guides/auth/auth-smtp) ·
[AWS Free account plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html) ·
[Amplify pricing](https://aws.amazon.com/amplify/pricing/) ·
[GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
