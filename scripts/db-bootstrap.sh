#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
exec corepack pnpm --filter @research-tracker/migrations db:bootstrap:local
