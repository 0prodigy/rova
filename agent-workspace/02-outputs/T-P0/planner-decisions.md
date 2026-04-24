# T-P0 — Planner decisions on implementer escalations

Written 2026-04-25 in response to implementer's 4 escalation items.

## 1. Lint waiver — **GRANTED**

**Decision:** Criterion 9 is PASS for T-P0 scope. T-P0-touched files have zero lint errors. The 60 pre-existing errors in `razorpay.ts`, `stripe.ts`, `bluesky.ts`, `twitter.ts`, `useSubscription.ts`, `middleware.ts` are pre-pivot debt.

**Action:** Add backlog ticket T-BACKLOG-001 "Fix pre-existing lint errors in legacy social + billing lib files" to tickets board. Not a T-P0 blocker.

## 2. Live E2E verification — **PLANNER DUTY**

**Decision:** Acknowledged. The brief states "I (planner) will re-run `scripts/run-user-flow.sh` on a clean clone before signing off." This runs on user's machine. T-P0 is "landed pending live verification."

**Action:** User to run `./scripts/run-user-flow.sh` and report exit code.

## 3. Migration strategy — **IMPLEMENTER MISSTEP. M7 FIX REQUIRED.**

**Decision:** Option B — use `supabase start` + `supabase db reset` in the E2E, not raw psql against vanilla pgvector postgres. Migrations 005–022 target Supabase Postgres (auth schema, pgsodium, etc.); a vanilla pgvector container is the wrong runtime.

**Root cause:** Implementer didn't catch that vanilla pgvector is not Supabase Postgres. The brief + Supabase playbook both point at `supabase start` / `supabase db reset`, but the playbook was focused on migration application, not on the E2E stack shape. That gap has now been closed — see new playbook `06-playbooks/supabase-local-e2e.md`.

**Action:** M7 follow-up (see new brief update below). Implementer fixes `run-user-flow.sh` per the playbook, renames compose's `postgres` → `langfuse-postgres` (app DB comes from `supabase start`), adds `host.docker.internal` mappings on app services, updates `.env.example` and the CI workflow. Playbook is authoritative.

## 4. Zernio grep residues — **PER-FILE DECISIONS**

| File | Decision | Rationale |
|------|----------|-----------|
| `app/scripts/zernio-setup-and-sync.js` | **DELETE** | Old setup script; not in any build/runtime path. Dead weight. |
| `app/src/lib/migrations/004_add_zernio_api_key.sql` | **KEEP AS-IS** | Historical migration. 024 drops the column. Renaming creates migration ledger drift. Leave it. |
| `app/src/app/api/subscription/usage/route.ts:75` | **UPDATE** | Change `.eq("category", "zernio_call")` → remove the filter or change to `.eq("category", "llm_call")`. Implementer picks the cleaner wording per surrounding code. |
| `rova-agent/src/rova_agent/adapters/base.py` comment | **UPDATE** | Reword comment to drop "zernio" — talk about "paid third-party endpoints" generically. |
| `rova-agent/src/rova_agent/adapters/registry.py` docstring | **UPDATE** | Drop the Zernio example; use a generic example or remove. |
| `infra/supabase/migrations/024_zernio_rip.sql` | **KEEP** | This IS the removal migration; the word must stay in the filename + DROP statements. |
| `agent-workspace-archive-2026-04-25/**` | **KEEP (ignored)** | Archive is expected and out of scope. |

**Action:** Roll into M7 commit.

## 5. GitHub Actions workflow — **PLANNER VERIFY ON PUSH**

**Decision:** Acknowledged. Implementer followed "do not push." After M7 lands + user confirms live E2E green, planner pushes + verifies the workflow runs green on the resulting PR.

---

## M7 summary (send back to implementer)

Scope: fix the migration/E2E stack shape + clean up the 3 zernio residues + delete `app/scripts/zernio-setup-and-sync.js`. One commit.

Reference playbook: `agent-workspace/06-playbooks/supabase-local-e2e.md`.

Done-criteria additions:
- [ ] `./scripts/run-user-flow.sh` uses `supabase start` + `supabase db reset` (not raw psql).
- [ ] `docker-compose.yml` has no `postgres` service for the app DB; `langfuse-postgres` handles Langfuse only.
- [ ] App services have `extra_hosts: ["host.docker.internal:host-gateway"]`.
- [ ] `.env.example` documents the Supabase-local DATABASE_URL + auto-export pattern.
- [ ] `.github/workflows/user-flow.yml` uses `supabase/setup-cli@v1` + `supabase start` before the user-flow script.
- [ ] `app/scripts/zernio-setup-and-sync.js` deleted.
- [ ] `app/src/app/api/subscription/usage/route.ts:75` Zernio reference removed.
- [ ] `rova-agent/src/rova_agent/adapters/base.py` + `registry.py` Zernio comments/docstrings updated.
- [ ] Final grep: `grep -rI "zernio\|Zernio\|ZERNIO" --exclude-dir=agent-workspace-archive-2026-04-25 --exclude-dir=.git --exclude-dir=node_modules --exclude-dir=.venv .` returns only: `infra/supabase/migrations/024_zernio_rip.sql` + `app/src/lib/migrations/004_add_zernio_api_key.sql` (both approved to stay).
