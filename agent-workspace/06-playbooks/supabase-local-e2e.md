# Supabase local E2E — correct dev-loop shape

## Symptoms
- `run-user-flow.sh` applies migrations via raw `psql -f` and fails on migrations 005–022.
- Errors look like `ERROR: schema "auth" does not exist`, `function auth.uid() does not exist`, `extension "pgsodium" is not available`.
- Implementers try to "fix" by rewriting the old migrations, adding `|| true`, or skipping 001–022 entirely. All three are wrong.

## Root cause
Our migrations target **Supabase's Postgres**, which includes `auth.*`, `storage.*`, `graphql.*`, RLS helpers, and extensions (`pgsodium`, `pgjwt`, `pgcrypto`, `pgvector`). A vanilla `postgres:*-pgvector` Docker image has none of that. Running `psql` against vanilla Postgres will fail for any migration that touches Supabase internals.

The correct local DB is whatever `supabase start` spins up — a full Supabase Postgres with all the extensions and schemas present.

## Exact working procedure

### Prereqs (once per laptop)
```bash
brew install supabase/tap/supabase
supabase --version    # >= 2.0
docker info > /dev/null    # Docker daemon running
```

### E2E dev loop (what `run-user-flow.sh` must do)

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

# 1) Supabase local stack on ports 54321..54324
supabase start

# 2) Apply all migrations — CLI handles ordering + auth + pgsodium
supabase db reset --no-seed
# Seed after reset
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
  -f "$ROOT/scripts/seed-test-user.sql"

# 3) Export the Supabase-local connection URL for every other service
export DATABASE_URL="postgresql://postgres:postgres@host.docker.internal:54322/postgres"
export SUPABASE_URL="http://host.docker.internal:54321"
export SUPABASE_ANON_KEY="$(supabase status --output json | jq -r '.API.anon_key')"
export SUPABASE_SERVICE_ROLE_KEY="$(supabase status --output json | jq -r '.API.service_role_key')"

# 4) Bring up core-OSS services (postgres in compose is NOT the app DB;
#    compose's postgres is for Langfuse only)
docker compose up -d --wait

# 5) Smoke E2E
curl -fsS -X POST http://localhost:8000/goal \
  -H 'content-type: application/json' \
  -d '{"user_id":"00000000-0000-0000-0000-000000000001","prompt":"smoke"}'

# ... poll, verify, etc ...

# 6) Teardown
docker compose down -v
supabase stop
```

### docker-compose.yml implications
- The `postgres` service in `docker-compose.yml` is **only Langfuse's backing DB**, not the app DB. Rename it `langfuse-postgres` to prevent confusion. (The implementer already separated these — good.)
- `rova-agent` and `rova-web` connect to Supabase via `DATABASE_URL=postgresql://postgres:postgres@host.docker.internal:54322/postgres` passed in via env, not via a compose service.
- On Linux hosts, `host.docker.internal` resolves via `extra_hosts: ["host.docker.internal:host-gateway"]` per service.

### `.env.example` additions
```
# Supabase local is spun up by `supabase start`; these values are emitted by
# `supabase status`. scripts/run-user-flow.sh exports them automatically.
# You only need to set these explicitly if you're running against a cloud project.
SUPABASE_URL=http://host.docker.internal:54321
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
DATABASE_URL=postgresql://postgres:postgres@host.docker.internal:54322/postgres
```

### CI (`.github/workflows/user-flow.yml`)
```yaml
jobs:
  user-flow:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: supabase/setup-cli@v1
        with: { version: latest }
      - run: supabase start
      - run: ./scripts/run-user-flow.sh
        env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY_TEST }}
```
The CI needs a real LLM test key in secrets. The smoke goal makes one LLM call per run — budget ≤$0.01 per CI run.

## Why this works
- `supabase start` provisions the exact Postgres our migrations expect (schemas + extensions + auth + storage).
- `supabase db reset` applies every migration in `infra/supabase/migrations/` in filename order, using the same ledger logic as `supabase db push` but against local.
- Our app services connect across the docker bridge via `host.docker.internal:54322` — the Supabase DB port.
- `docker-compose` runs everything else (LiteLLM, Langfuse, Playwright, Envoy, rova-agent, rova-web) isolated from the DB.

## Known gotchas
- **Do not add a `postgres` service in `docker-compose.yml` for the app DB.** It will drift from Supabase-local and cause "works in compose, fails in prod" confusion.
- **`supabase start` can take 60–90s on first run** (downloads images). Script must poll `supabase status` or a healthcheck before proceeding.
- **`host.docker.internal` does not resolve inside compose on Linux without `extra_hosts`.** Every app service in compose must have `extra_hosts: ["host.docker.internal:host-gateway"]`.
- **`supabase db reset` truncates everything.** Seeds run after. Do not expect user-entered data to survive a reset.
- **Supabase local emits different anon/service-role JWTs per project**; the script must read them from `supabase status --output json`, not hardcode.
- **Rate-limit the LLM test key** used in CI. A flaky retry loop can burn budget fast.
