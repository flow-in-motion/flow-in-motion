# Overview

A functioning application that several researchers can use concurrently through realistic project, task, daily-note and regulated-record workflows. The MVP must be deployable, testable and suitable for controlled improvement after the initial pilot. It must not require a later architectural rewrite merely to add users, modules, capacity or stronger infrastructure.

## Local Development Setup

### Prerequisites

- Node.js (version pinned in `.nvmrc`) — install via [nvm](https://github.com/nvm-sh/nvm) or [fnm](https://github.com/Schniz/fnm)
- pnpm (version pinned in `package.json`'s `packageManager` field, managed via Corepack)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running, not just installed)

### 1. Clone and enter the repo

```bash
git clone https://github.com/flow-in-motion/flow-in-motion.git
cd flow-in-motion
```

### 2. Use the correct Node version

```bash
nvm use
```

If you don't have this Node version installed yet:

```bash
nvm install
nvm use
```

### 3. Install dependencies

Use Corepack to run the pnpm version pinned in `package.json`.

```bash
corepack pnpm install --frozen-lockfile
```

### 4. Configure the local environment

```bash
cp .env.example .env
cp apps/web/.env.example apps/web/.env
```

The root example configures local PostgreSQL on `127.0.0.1:5433`. If you
change its port, update all three PostgreSQL port settings together.
Use a development Supabase project for Auth and supply its URL and
publishable key to the frontend. Store server credentials in the root
`.env`.

### 5. Start and verify PostgreSQL

```bash
docker compose up -d --wait
corepack pnpm --filter @research-tracker/migrations db:bootstrap:local
corepack pnpm --filter @research-tracker/migrations db:migrate
corepack pnpm --filter @research-tracker/migrations db:verify
```

Bootstrap creates the provider role names needed by the migration SQL and
two logins. `research_tracker_migration` owns application schema objects.
`research_tracker_app` is the API login and is subject to row-level security.
`docker compose down` stops the service while retaining local data.

For isolated database CI validation and release procedures, see the
[database release runbook](docs/runbooks/database-release.md). For a new
hosted project, see the
[Supabase setup runbook](docs/runbooks/supabase-empty-database-deployment.md).

### 6. Run the API

Invitation emails are delivered by Amazon SES. Verify the sender identity in
the same AWS region, set `INVITATION_EMAIL_FROM` in `.env`, and make AWS
credentials available through the normal SDK credential chain (for example,
`AWS_PROFILE=research-dev` locally or an IAM role in deployment). The identity
needs `ses:SendEmail` permission. While an SES account is in
sandbox mode, recipient addresses must also be verified.

```bash
corepack pnpm dev
```

This starts the NestJS API in watch mode at `http://localhost:3000`. Verify it's running:

```bash
curl http://localhost:3000/health/live
curl http://localhost:3000/health/ready
```

Both should return `200 OK` with a small JSON body. `/health/ready` will return `503` if PostgreSQL isn't running.

### 7. Run the web app

```bash
corepack pnpm --filter @research-tracker/web dev
```

This starts the Vite dev server at [http://localhost:5173](http://localhost:5173).

### 8. Useful root-level commands

Run from the repo root, across all workspace packages:

```bash
corepack pnpm lint         # lint all packages
corepack pnpm type-check   # type-check all packages
corepack pnpm test         # run all backend tests
corepack pnpm build        # production build for apps
```

### 9. Stopping local services

```bash
docker compose down
```

This stops the containers but **keeps your data**. To fully reset (delete all local data):

```bash
docker compose down -v
```

### Troubleshooting

- **`ERR_PNPM_IGNORED_BUILDS` during install** — run `pnpm approve-builds`, select the listed packages, then re-run `pnpm install`.
- **`ERR_PNPM_OUTDATED_LOCKFILE`** — someone changed a `package.json` without updating the lockfile. Run `pnpm install` (without `--frozen-lockfile`) to regenerate it, then commit the result.
- **Port already in use (5432, 3000, or 5173)** — something else on your machine is using that port. Stop it, or check what's using it with `lsof -i :<port>`.
- **Postgres login fails after changing `.env`** — Postgres only applies `POSTGRES_USER`/`POSTGRES_PASSWORD`/`POSTGRES_DB` on first container creation. If you change these after the fact, run `docker compose down -v` (removes local data) and `docker compose up -d` again to reinitialize.

```

```
