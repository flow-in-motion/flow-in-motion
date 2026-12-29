# Zero-cost hosted staging: Supabase Free + Render Free + Cloudflare Pages + Resend Free

Assessed 29 December 2026. Branch `trial/integration-rc` at `47876eb`. Nothing signed up, provisioned, pushed or spent.
Marks: **[V n]** vendor page read today (source n) · **[C]** read in code · **[R]** run locally with fake settings · **[U]** unverified.
Vendor pages were read through a summarising fetch tool; re-read the quoted terms at signup.

## Verdict: GO WITH CONDITIONS

The stack can host a **synthetic-only functional rehearsal** for one or two testers at no cost. No code change is needed to boot.
It is **not** production-equivalent staging: it closes none of the capacity, restore, Lambda or SES gates.
Email to more than one inbox is **not** free unless you already own a domain you can add DNS records to.

## Blockers (settle before creating anything)

1. **Getting the code to Render without publishing unpatched fixes.** Render deploys from Git (or an image). The branch is
   16 commits ahead of `origin/main` and unpushed [C], the repository is public, and it holds fixes for faults that the
   released code still has, such as paper takeover (`trial-release-candidate.md:27-38`) [C]. **Do not push it to the public
   repo before production is patched.** Use a private repository holding a non-`main` branch, Actions disabled, no secrets,
   with Render's GitHub access limited to it. Cloudflare can take a local build by Direct Upload [V 17].
2. **Email domain.** Resend needs a domain you own [V 21]. Without one, the test sender reaches only the Resend account's
   own address [V 22]. Choose option A, B or C under Email.
3. **Free-project quota.** Two active Free projects per person, counted across every organization where any Owner or Admin
   belongs [V 2]. Check before creating the new organization. Paid Pro projects are not "free projects".
4. **Card prompts.** If any vendor asks for a card, stop. Render has in the past asked some accounts for card verification
   (US$1 hold) [V 27: old forum thread, search summary only]; its current pages say no card is needed [V 11].

## Conditions

- **Put Render and Supabase both in Singapore.** Render has no Sydney region and cannot move a service later [V 8]. The API
  pool is fixed at one connection (`postgres-pool.config.ts:44`) and every request holds it for its whole transaction
  (`request-context.interceptor.ts:100-130`), including the JWT user lookup queue (`jwt.strategy.ts:84-88`) [C]. On one
  always-on instance, all requests serialise and anything queued over 5 s fails (`:45-48`). Cross-region round trips would
  make this likely on parallel page loads [U, not measured]. Staging data is synthetic, so Sydney residency is not needed.
- Set `NODE_ENV=production`. `staging` is accepted but turns Swagger on (`create-app.ts:60-69`) [C][R].
- Set `SUPABASE_SECRET_KEY`. First-time users and account deletion call the Auth admin API (`jwt.strategy.ts:91-95`,
  `supabase-admin.service.ts:19-25`) [C]. Without it a new user's first request returns 503.
  **This contradicts `isolated-staging.md:63` ("omit the Auth admin key"), so the AWS runbook has the same defect.**
- Synthetic data only, no real participants. The privacy page says hosting is AWS Sydney (`privacy.tsx:150-153`) [C], and
  Render's terms mention processing personal information in the United States [V 6].
- No load testing. Render and Supabase both bar disruptive load [V 7][V 3], and results on free compute mean nothing here.

## API on Render: code check

| Item | Finding |
| --- | --- |
| Entry point | `node apps/api/dist/main.js` runs a normal listener (`main.ts:4-9`). Booted with no AWS variables [C][R] |
| Port and bind | Reads `PORT`; no host argument (`main.ts:7-9`). Answered on IPv4 locally [R]. Render needs `0.0.0.0`; Node's default should satisfy it on Linux [U] [V 9] |
| Config validation | No AWS value required. `AWS_REGION` has a default, `DATABASE_SECRET_ARN` is optional (`env.validation.ts:15,71`). Production mode requires port 6543 (`:82`) [C][R] |
| Secrets Manager | Only the Lambda handlers load it (`lambda.ts:28`) [C] |
| Health check | Use `/health/live` (200 without a database) [R]. `/health/ready` and `/` returned **500** with no database [R]. Do not use `/` |
| CORS | Single exact origin `APP_URL` (`create-app.ts:45-50`). Preview subdomain got no allow header [R]. No trailing slash |
| Proxy trust, rate limit | Neither exists; nothing reads client IP [C]. Production throttles at API Gateway; **this API would be unthrottled and public** |
| TLS | `verify-full` with `POSTGRES_SSL_CA` works on any host (`postgres-pool.config.ts:16-22`); `POSTGRES_VERIFY_SUPABASE_PROJECT=true` accepts a regional pooler host [C][R]. Live handshake [U] |
| Shutdown | No shutdown hooks; restarts drop in-flight requests [C]. Render may restart Free services at any time [V 4] |
| Build | `corepack enable && pnpm install --frozen-lockfile --prod=false && pnpm --filter @research-tracker/api build` [U on Render]. `--prod=false` keeps build tools when `NODE_ENV=production` [V 28]. Node from `.node-version` 24.18.0 [V 10] |

Render environment: `NODE_ENV`, `APP_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `POSTGRES_HOST`, `POSTGRES_PORT=6543`,
`POSTGRES_DB`, `POSTGRES_RUNTIME_USER`, `POSTGRES_RUNTIME_PASSWORD`, `POSTGRES_SSL_MODE=verify-full`, `POSTGRES_SSL_CA`,
`POSTGRES_VERIFY_SUPABASE_PROJECT=true`. No `AWS_*`, migration or bootstrap credentials.

## Email

- **The app sends one kind of email:** the feedback notification, through the SES SDK (`feedback.module.ts:24-29`,
  `feedback-email.service.ts:123-167`) [C]. Leave `FEEDBACK_EMAIL_TO` and `INVITATION_EMAIL_FROM` unset: it logs "skipped"
  and the feedback is still saved (`:63-71`). If set without AWS credentials, the send fails and is caught (`:174-185`).
- Invitations are not sent by the server; the browser opens a `mailto:` draft (`collaborator-roster.tsx:55-83`) [C].
- Render Free blocks ports 25, 465 and 587 [V 4]. **This does not matter:** Supabase, not the API, talks to Resend.
- Supabase's built-in sender reaches project team members only, 2 an hour [V 15]. New Free projects cannot edit templates
  with it [V 16]. The app needs `token_hash` links (`staging-provisioning-approval.md:46`), so custom SMTP (or a Send Email
  hook) is required for the real email flow.
- Resend Free: 100/day, 3,000/month, 3 domains, no pay-as-you-go [V 19]. SMTP `smtp.resend.com`, user `resend` [V 24].
  Set Supabase's email limit deliberately (30/hour by default once SMTP is set in the dashboard) [V 15].
- Keep bounces under 4% and spam under 0.08% [V 25]. **Never send signups to made-up addresses**: one bounce in a small
  drill breaks the limit. Do not open a second Resend account to get round limits [V 25].

| Option | Cost | What it tests |
| --- | --- | --- |
| **A. No domain:** Resend SMTP with `onboarding@resend.dev` | 0 | Signup and reset to **one** inbox, the account owner's [V 22]. Works through Supabase SMTP [U] |
| **B. Subdomain of a domain you already own** | 0 | Any consenting inbox. Add only new records under the subdomain: `send.<sub>` MX and TXT, `resend._domainkey.<sub>` TXT [V 23]. Leave existing production records alone. It still edits the production DNS zone, so needs separate approval. It also shares that domain's reputation |
| **C. No email** | 0 | Disable signups, create confirmed users with the admin API. `generateLink` makes links without sending [V 26]; token fields [U] |

Buying a new domain is roughly US$10-15 a year [U] and breaks the zero-cost limit. **Recommended: C first, then A; B if approved.**

## Frontend on Cloudflare Pages

- Build locally and use Direct Upload to the production branch. No Git connection, no automatic previews. A Direct Upload
  project cannot switch to Git later [V 17].
- Build variables: `VITE_API_URL` (Render URL), `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`. Missing Supabase
  values throw at startup; a missing API URL silently falls back to `localhost:3000` (`client.ts:5-8`) [C]. Start from a
  checkout with no production `.env` files, and search `dist` for production hosts before upload.
- SPA fallback is automatic with no top-level `404.html` [V 29]; the build has none [C].
- `customHttp.yml` is Amplify-only. Write a staging `_headers` into `dist` (limit 100 rules [V 30]) with the same HSTS,
  frame, nosniff, referrer and cache headers, `X-Robots-Tag: noindex`, and the CSP from `customHttp.yml:13` narrowed to
  `connect-src 'self' https://<api>.onrender.com https://<ref>.supabase.co`. Behaviour on fallback routes [U], check it.
- Production and preview URLs are public by default [V 31]. Access can protect both [V 32], but Zero Trust setup requires
  payment details even on its Free plan [V 33]. **Do not enable it.** Accept a public login page; close access at Auth.
- Pages is still supported; Cloudflare steers new projects to Workers static assets [V 34, search summary].

## Database release gate on Supabase Free

- Bootstrap, `db:plan`, `db:migrate`, `db:verify [--empty]` use the IPv4 shared pooler, session mode 5432; the API uses
  transaction mode 6543. Direct connections are IPv6-only without a paid add-on [V 35]. Should work [U: never run hosted].
- `db:dry-run` refuses non-loopback targets (`run-migrations.mjs`) [C], so rehearsal stays local.
- **Two ledgers:** the runner writes only `drizzle.__drizzle_migrations` (`migration-history.mjs:4`). An empty project will
  not reproduce production's second `supabase_migrations` ledger (`trial-release-candidate.md:76-108`) [C].
- The 0112 to 0118 upgrade is not reproduced by migrating an empty project. The runner applies everything pending [C].
- `db:*` scripts load the root `.env` (`database/migrations/package.json`) [C]. **Run them from a fresh checkout with a
  staging-only `.env`.**
- Restricted runtime role: created by `db:bootstrap:supabase` and checked by `db:verify` [C]; result on hosted [U].

## Vendor summary

| Vendor | Eligibility | Key free limits | How a charge could happen | Safeguard |
| --- | --- | --- | --- | --- |
| Supabase Free | Business or professional use [V 36]. No excessive accounts [V 3] | 500 MB, 5 GB egress, 50k MAU, no backups, 1-day logs; pauses after a low-activity week [V 1]; restorable for 1 year [V 37]; Nano 0.5 GB, pool 15 / 200 clients [V 38] | Only by upgrading the organization [U, inferred]. Over quota leads to restrictions [V 2] | Separate organization on Free, no payment method, never add to the Pro org |
| Render Hobby | 16+, able to contract [V 6]. Free is not for production [V 4] | 750 h/month; sleeps after 15 idle minutes, ~1 min wake; no disk, shell or one-off jobs [V 4]; 512 MB [V 5]; 5 GB out, 500 build minutes [V 5] | **With a card:** extra bandwidth US$0.15/GB and build minutes are billed [V 5][V 12]; choosing a paid instance, or a cron job (from US$1/month) [V 39] | No card: excess suspends services or stops builds [V 4][V 13]. Select **Free** instance. Auto-deploy off |
| Cloudflare Pages Free | Authority to bind; free service can be ended [V 40] | 500 builds, 20k files, 25 MiB each [V 41] | Buying a paid plan or add-on [V 40] | No payment method, no Zero Trust, no Functions or paid products |
| Resend Free | Opted-in recipients only [V 25] | 100/day, 3,000/month [V 19]; then HTTP 429 [V 42] | Paid plan only; no free overage [V 19] | No card. One sending-only API key, kept in Supabase |

Do not add keep-alive pingers to dodge sleep or pausing. Restore a paused project by hand before each session.

## Security and separation

- New Supabase organization, project, keys, database passwords and CA. Nothing copied from production. No production data.
- **Turn off "Allow new users to sign up"** [V 43] and anonymous sign-ins. The publishable key ships in the public bundle, so
  hiding the signup page is not a control. Open signup only during a watched email drill, then close it.
- The app uses no Supabase Data API, storage or realtime calls [C]. Disable the Data API as well.
- Secrets live only in Render's environment, Supabase's SMTP settings and the password manager. Never in the repo, a
  `render.yaml`, build variables prefixed `VITE_`, or chat. The service key has full Auth admin power.
- Public unauthenticated surface: health endpoints and `/`, both unthrottled; `/health/ready` and `/` use the single pool.
- Use new `sb_publishable_` / `sb_secret_` keys [V 44]. The API accepts only ES256/RS256 (`jwt.strategy.ts`) [C]; new
  projects use asymmetric keys [V 45, search summary], so confirm ES256 or RS256, not Ed25519, in the dashboard.

## What this proves, and what it does not

**Proves:** migrations and `db:verify` against hosted Supabase roles, pooler and TLS; real Auth and token checks; app
workflows and workspace isolation; CORS, SPA routing and a translated CSP; with A or B, real Auth email and templates.

**Does not prove:** Lambda bundle, adapter, cold starts, 25 s timeout and payload limits; API Gateway throttling and CORS;
Secrets Manager and IAM; SES delivery and feedback email; Amplify headers and rewrites; OpenTofu/SAM deploy path;
CloudWatch alarms; many-instance pooler behaviour, Lambda concurrency 10, any capacity or latency figure; the daily
cleanup and usage snapshot schedule (`template.yaml:166-174`) [C]; managed backup and restore; production ledger parity.

Cleanup can be run by hand from an operator machine via `dist/cleanup-lambda` `handler()` with staging variables [C][U].
The existing CI and local-stack rehearsal, and the paid Micro restore drill, are still needed for those gates.

## Changes required (none made)

| Change | Need |
| --- | --- |
| Private Git source (or patch production first) | Required |
| Render settings and variables above; health path `/health/live` | Required, configuration |
| Staging `_headers` in the upload; Supabase URLs `/auth/confirm` and `/auth/callback`, and token-hash templates | Required, configuration |
| Fix `isolated-staging.md:63` to include the Auth admin key | Required, docs |
| Configurable pool size (e.g. `POSTGRES_POOL_MAX`, default 1, about 5 on Render) with a test | Recommended code |
| API rate limit with proxy trust; readiness returning 503 | Optional code |

## Provisioning checklist (needs your approval, in order)

- [ ] Approve scope: synthetic data only, functional rehearsal, the coverage gaps above, spend ceiling **US$0**, no cards.
- [ ] Choose code delivery (private repository) and email option (A, B or C). B needs DNS approval.
- [ ] Name the operator(s); confirm each Owner/Admin has a spare Free project slot.
- [ ] Approve creating: Supabase Free organization and Singapore project; SSL enforcement on; signups off.
- [ ] Run bootstrap, `db:plan`, `db:migrate`, `db:verify --empty` from a fresh staging-only checkout; record results.
- [ ] Approve creating: private repository and push; Render Free service in Singapore, auto-deploy off, pinned commit.
- [ ] Approve creating: Pages project; build with staging values; check `dist`; upload with `_headers`.
- [ ] Check CORS, anonymous 401, `/api/docs` 404, new-user first sign-in, one create/read, two-workspace isolation.
- [ ] If A or B: create the Resend account and key, set Supabase SMTP, run the drill, close signup again.
- [ ] Confirm every billing page shows Free and no payment method. Set a teardown date and owner.
- [ ] While creating the project, check that SSL enforcement and the Singapore region are offered on Free [U].

## Sources

1 https://supabase.com/pricing · 2 https://supabase.com/docs/guides/platform/billing-faq · 3 https://supabase.com/aup · 4 https://render.com/docs/free · 5 https://render.com/pricing · 6 https://render.com/terms ·
7 https://render.com/acceptable-use · 8 https://render.com/docs/regions · 9 https://render.com/docs/web-services · 10 https://render.com/docs/node-version ·
11 https://render.com/articles/platforms-with-a-real-free-tier-for-developers-in-2026 · 12 https://render.com/docs/outbound-bandwidth · 13 https://render.com/docs/faq · 15 https://supabase.com/docs/guides/auth/auth-smtp ·
16 https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier · 17 https://developers.cloudflare.com/pages/get-started/direct-upload/ · 19 https://resend.com/pricing ·
21 https://resend.com/docs/dashboard/domains/introduction · 22 https://resend.com/docs/knowledge-base/403-error-resend-dev-domain · 23 https://resend.com/docs/knowledge-base/cloudflare ·
24 https://resend.com/docs/send-with-supabase-smtp · 25 https://resend.com/legal/acceptable-use · 26 https://supabase.com/docs/reference/javascript/auth-admin-generatelink ·
27 https://community.render.com/t/free-web-service-issue/18026 · 28 https://pnpm.io/cli/install · 29 https://developers.cloudflare.com/pages/configuration/serving-pages/ ·
30 https://developers.cloudflare.com/pages/configuration/headers/ · 31 https://developers.cloudflare.com/pages/configuration/preview-deployments/ · 32 https://developers.cloudflare.com/pages/platform/known-issues/ ·
33 https://developers.cloudflare.com/cloudflare-one/setup/ · 34 https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/ · 35 https://supabase.com/docs/guides/database/connecting-to-postgres ·
36 https://supabase.com/terms · 37 https://supabase.com/docs/guides/platform/free-project-pausing · 38 https://supabase.com/docs/guides/platform/compute-and-disk · 39 https://render.com/docs/cronjobs ·
40 https://www.cloudflare.com/terms/ · 41 https://developers.cloudflare.com/pages/platform/limits/ · 42 https://resend.com/docs/knowledge-base/account-quotas-and-limits ·
43 https://supabase.com/docs/guides/auth/general-configuration · 44 https://supabase.com/docs/guides/api/api-keys · 45 https://supabase.com/blog/jwt-signing-keys
