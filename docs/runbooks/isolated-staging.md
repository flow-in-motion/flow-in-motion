# Isolated staging deployment

Use `infrastructure/opentofu/environments/staging` with a dedicated AWS account, a separate empty Supabase project, an independent HTTPS frontend origin, and synthetic test data. Start from the reviewed application commit in a fresh checkout and shell. Keep production AWS credentials, Supabase keys, passwords, Auth users, backups, seeds, and `.env` files out of this deployment. The commands below use Bash and assume AWS CLI, OpenTofu 1.12+, the repo’s Node/pnpm versions, Make, and ZIP tooling.

The staging stack uses the API Gateway HTTPS endpoint and the same Lambda build as production. The Lambda runs Nest in production mode to keep Swagger disabled and enforce the transaction pooler port. API Gateway throttles requests at five per second with a burst of ten. The stack includes no archive cleanup Lambda or schedule, SES identity or permissions, custom domain, DNS records, or GitHub deployment role. Feedback records can be saved, with email delivery skipped.

## 1. Verify the target and state bucket

Get the staging and production IDs and Supabase project references independently from the environment inventory. Select a short-lived staging-only AWS profile with no production role access and start with a shell free of inherited AWS credential or endpoint overrides. Replace the placeholders below before running. Keep the default OpenTofu workspace.

```bash
set -euo pipefail
export AWS_PROFILE='flow-in-motion-staging'
export AWS_REGION='ap-southeast-2'
export TF_WORKSPACE=default
export TF_VAR_aws_region="$AWS_REGION"
export TF_VAR_staging_aws_account_id='<staging AWS account ID>'
export TF_VAR_production_aws_account_id='<production AWS account ID>'
export TF_VAR_staging_supabase_project_ref='<staging Supabase project reference>'
export TF_VAR_production_supabase_project_ref='<production Supabase project reference>'
export TF_VAR_frontend_origin='https://<staging frontend hostname>'

[[ "$TF_VAR_staging_aws_account_id" =~ ^[0-9]{12}$ ]]
[[ "$TF_VAR_production_aws_account_id" =~ ^[0-9]{12}$ ]]
[[ "$TF_VAR_staging_aws_account_id" != "$TF_VAR_production_aws_account_id" ]]
[[ "$TF_VAR_staging_supabase_project_ref" =~ ^[a-z0-9]{20}$ ]]
[[ "$TF_VAR_staging_supabase_project_ref" != "$TF_VAR_production_supabase_project_ref" ]]
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$TF_VAR_staging_aws_account_id" ]]

staging_root='infrastructure/opentofu/environments/staging'
state_bucket="flow-in-motion-staging-opentofu-state-${TF_VAR_staging_aws_account_id}"
```

An approved staging administrator creates the named bucket in the staging account and region before initialization. Block all public access, require HTTPS, enable versioning and default encryption, and restrict permissions to staging operators. Grant the deployment identity S3 list access as needed by the backend, read/write access to `flow-in-motion/staging/opentofu.tfstate`, and read/write/delete access to its `.tflock` object. Check ownership before initialization. [OpenTofu S3 backend permissions](https://opentofu.org/docs/language/settings/backends/s3/)

```bash
aws s3api head-bucket --bucket "$state_bucket" \
  --expected-bucket-owner "$TF_VAR_staging_aws_account_id"
```

## 2. Hand off the database to Codex4

Before planning a deployment, use the Codex4 migration procedure and the [empty database runbook](supabase-empty-database-deployment.md) to bootstrap the staging project, apply the migrations for the chosen application commit, and run the verifier. Give the migration operator only staging connection details. Record the staging project reference, migration revision, and successful verification alongside deployment approval. Complete the empty-database verification before creating app records. A successful `/health/ready` later proves database connectivity, so retain the migration verification as a separate readiness requirement.

Enable SSL enforcement. Copy the shared pooler host directly from the staging project’s Connect panel. Bootstrap and migration use session mode on port `5432`. Lambda uses transaction mode on port `6543` with the restricted runtime role. Verify the staging project suffix on all pooler usernames. [Supabase SSL verification](https://supabase.com/docs/guides/platform/ssl-enforcement)

Disable public sign-up and leave custom SMTP unconfigured. Use the Supabase no-op Send Email Auth Hook in staging to suppress Auth email while password sign-in stays available. Create synthetic test users with confirmed email directly in Auth and use addresses outside the organization’s team. [Supabase guidance for suppressing Auth email](https://supabase.com/changelog/29370-supabase-auth-changes-to-default-email-provider)

Create `flow-in-motion/staging/api-database` in Secrets Manager in the staging account and region, using the service’s default encryption key. OpenTofu looks up the secret metadata and the Lambda reads the payload at startup. The JSON value has this shape. Keep the payload in Secrets Manager and the team password manager.

```json
{
  "POSTGRES_HOST": "<staging transaction pooler hostname from Connect>",
  "POSTGRES_PORT": "6543",
  "POSTGRES_DB": "postgres",
  "POSTGRES_RUNTIME_USER": "research_tracker_app.<staging Supabase project reference>",
  "POSTGRES_RUNTIME_PASSWORD": "<staging runtime role password>",
  "POSTGRES_SSL_MODE": "verify-full",
  "POSTGRES_SSL_CA": "-----BEGIN CERTIFICATE-----\n<PEM body from staging Supabase Database Settings>\n-----END CERTIFICATE-----\n",
  "SUPABASE_SECRET_KEY": "<staging project secret key>"
}
```

Verify the transaction-pooler host, project suffix, and server CA against the staging project before storing the secret. Omit bootstrap and migration credentials. Add the staging project's own `SUPABASE_SECRET_KEY`: a first sign-in and account deletion call the Auth admin API, and without the key a new user's first request returns 503. Use a Lambda artifact that supports `POSTGRES_SSL_CA` and `POSTGRES_VERIFY_SUPABASE_PROJECT`. Staging enables the latter check so the API requires the official Supabase transaction pooler with `verify-full` and a runtime username whose project suffix matches the staging Auth issuer before it connects.

## 3. Build, plan, and apply with approval

Lambda defaults to the staging account’s shared concurrency pool. To opt in to a cap, check `aws lambda get-account-settings --query AccountLimit.UnreservedConcurrentExecutions --output text`. AWS requires at least 100 slots to remain unreserved. If the account can accommodate the reservation, include `TF_VAR_lambda_reserved_concurrency` set to one through five in the reviewed plan. [AWS Lambda reserved concurrency](https://docs.aws.amazon.com/lambda/latest/dg/configuration-concurrency.html)

Build from the repository root using the existing Lambda packaging target. Keep the ZIP and saved plan private and available through application of the reviewed plan.

```bash
umask 077
deployment_dir="$(mktemp -d)"
mkdir "$deployment_dir/package"
pnpm install --frozen-lockfile
make build-ApiFunction ARTIFACTS_DIR="$deployment_dir/package"
export TF_VAR_lambda_package_path="$deployment_dir/lambda.zip"
(cd "$deployment_dir/package" && zip -q "$TF_VAR_lambda_package_path" dist/lambda.js)

tofu -chdir="$staging_root" init -reconfigure -input=false -lockfile=readonly
tofu -chdir="$staging_root" plan -input=false -lock-timeout=5m -out="$deployment_dir/staging.plan"
tofu -chdir="$staging_root" show "$deployment_dir/staging.plan"
```

Review the plan for the staging account, names, Supabase issuer, frontend origin, and exact secret ARN. Confirm that the plan only includes the expected staging API resources and that the budget and migration verification have been approved. After approval, recheck the AWS caller and apply the saved plan with its original ZIP.

```bash
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$TF_VAR_staging_aws_account_id" ]]
tofu -chdir="$staging_root" apply -input=false -lock-timeout=5m "$deployment_dir/staging.plan"
```

## 4. Verify the API and frontend

Wait for the Lambda update and check that liveness and readiness pass. Check for exactly the configured origin in the CORS response and for `401` on the anonymous profile request.

```bash
api_url="$(tofu -chdir="$staging_root" output -raw api_gateway_endpoint)"
api_lambda="$(tofu -chdir="$staging_root" output -raw api_function_name)"
aws lambda wait function-updated-v2 --function-name "$api_lambda"
curl --fail-with-body --silent --show-error "$api_url/health/live"
curl --fail-with-body --silent --show-error "$api_url/health/ready"
curl -fsS -D - -o /dev/null -X OPTIONS "$api_url/api/v1/me" \
  -H "Origin: $TF_VAR_frontend_origin" -H 'Access-Control-Request-Method: GET'
[[ "$(curl -sS -o /dev/null -w '%{http_code}' "$api_url/api/v1/me")" == 401 ]]
```

Configure the separate staging frontend host to serve `apps/web/dist` with the SPA fallback and the exact HTTPS origin used in the plan. Build it using the staging Supabase publishable key.

```bash
VITE_API_URL="$api_url" \
  VITE_SUPABASE_URL="https://${TF_VAR_staging_supabase_project_ref}.supabase.co" \
  VITE_SUPABASE_PUBLISHABLE_KEY='<staging publishable key>' \
  pnpm --filter @research-tracker/web build
```

Allow the same staging origin in Supabase Auth redirects. Sign in through the staging frontend with an auto-confirmed synthetic user and verify `GET /api/v1/me` returns `200` and the user’s synthetic profile. Verify one synthetic data create/read flow before sharing staging access.

Use the OpenTofu `log_group_names` and `alarm_names` outputs to find the staging CloudWatch resources. Check for recent API Gateway requests and Lambda activity. API Gateway logs contain request metadata and status and have 14-day retention, as does the Lambda log group. The CloudWatch 5xx, function error, and throttle alarms appear in the staging account without outbound alarm delivery.

## 5. Roll back or retire staging

For an application rollback, build the last known-good commit and review and apply a fresh staging plan using its ZIP. Preserve the deployed database migration history. Coordinate schema compatibility and any database recovery with Codex4 before rolling back the application.

To retire staging, verify the account and backend again and review a saved `tofu plan -destroy` before applying it with approval. The separately managed frontend host, Supabase project, runtime secret, and state bucket require separate cleanup after the stack is gone. Retain the state and deployment evidence according to the team’s retention policy and remove the local deployment ZIP and plan once they are no longer needed.
