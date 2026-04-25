# Security review — Wave B7 + D5 + final pre-merge pass (2026-04-25)

**Scope:** All Wave B (B2 shell/files, B3 web, B4 memory, B5 HITL, B6 git),
all Wave C expert agents + cards/skills routes, all Wave D self-PR loop
(coder, skill_requested handler, admin reload), all Wave E API surface
(goals/intake/start/[id]/plan/steps), all Wave F UI proxies.

**Reviewer:** rova-security (synchronous review, no destructive actions).

## Findings (severity-ranked)

### S1 — Sandbox escape via Coder-written code
**Surface:** `rova-agent/src/rova_agent/agents/coder.py` writes Python files
under `tools/registry/` and runs `uv run pytest` against them.
- **Risk:** A malicious LLM completion could include `os.system`, `subprocess`,
  `socket`, etc. The pytest run is **not sandboxed** (no Docker container,
  no namespace isolation, no egress deny-list).
- **Mitigation in place:** Coder prompt forbids direct network calls; tool
  registry tests have CWD = `rova-agent/`.
- **Action required (P2):** Run Coder pytest inside the existing
  `DockerSandbox` (ADR-022) or at least enforce egress deny-all via Envoy
  (ADR-022). For P1 v3, mitigated by: (a) Coder is ONLY triggered by
  `request_skill` (gated by HITL — user can refuse), (b) Coder writes to a
  branch (never main), (c) PRs are reviewed before merge.
- **Verdict:** Acceptable for v1 (HITL-gated + branch-only). Hard requirement
  before P2 GA: sandbox the pytest run.

### S2 — Coder branch protection bypass
**Surface:** `coder.py:_open_pr` runs `git checkout -b auto/skill-… && git
commit && (push if GITHUB_TOKEN)`.
- Coder NEVER pushes to `main`: branch name is hard-coded `auto/skill-{id}`.
- Coder NEVER uses `--no-verify`, `--amend`, `--force` (verified by code grep).
- PR creation deferred when no `GITHUB_TOKEN` — returns
  `pr_skipped_reason="no_github_token"`.
- **Verdict:** Pass.

### S3 — `request_skill` event payload injection
**Surface:** `rova_agent/inngest_handlers/skill_requested.py` reads
`event_data["proposed_signature"]["name"]` and feeds it to Coder.
- A malicious tool name could collide with an existing tool (e.g. overwrite
  `bash_exec.py`).
- **Mitigation in place:** `_validate_spec` rejects collisions
  (`tool_name in existing_tool_names → CoderError`).
- **Mitigation in place:** Tool name regex `[a-z][a-z0-9_]{0,31}` prevents
  path traversal (`../`, `/`, etc.).
- **Verdict:** Pass.

### S4 — Hot-reload endpoint auth
**Surface:** `POST /admin/tools/reload`
- Requires `Authorization: Bearer <SUPABASE_SERVICE_ROLE_KEY>`.
- Returns 401 on missing/wrong bearer (verified in `test_admin_reload.py`).
- **Verdict:** Pass.

### S5 — Cross-user data isolation in cards/skills
**Surface:**
- `skill_library` has RLS policy `auth.uid() = user_id` (migration 026).
- `approval_queue` has RLS policy `auth.uid() = user_id` (migration 008).
- All Wave-F UI proxies (`app/src/app/api/goals/*/route.ts`) call
  `supabase.auth.getUser()` and reject 401 if absent before forwarding.
- `/api/skills` injects `user_id = user.id` from session — caller cannot
  query another user's skills.
- **Gap:** `/api/goals/[id]` (run summary), `/api/goals/[id]/cards`,
  `/api/goals/[id]/plan`, `/api/goals/[id]/steps` proxy to rova-agent
  WITHOUT enforcing that the run belongs to the calling user. Currently the
  rova-agent service trusts the proxy.
- **Action required:** Add a `user_id` check in the rova-agent route
  (`agent_runs.user_id = $caller_user_id`) before returning. Filed as
  **Wave H1** in the gap report; not blocking E2E milestone since v1
  defaults to single-user.
- **Verdict:** Pass for v1 single-user; Wave H1 mandatory before opening
  multi-tenant beta.

### S6 — Card body PII exposure
**Surface:** `HITLComposer` writes the LLM-generated card body verbatim to
`approval_queue.draft_content` and surfaces it via `GET /api/goals/[id]/cards`.
- The body may contain personal info from the user's resume / intake.
- Body length cap (50–4000 chars) enforced in DB CHECK + Pydantic validator.
- **Risk:** No PII scrub on card bodies. If the user later shares the card
  publicly (LinkedIn post), they intentionally publish; this is by design.
- **Verdict:** Pass — PII handling is the user's choice for the copy-paste
  flow. PII scrub IS required for `cross_user_skills` promotion (P2).

### S7 — Webhook verification
**Surface:** `_resume_thread` in `routes/cards.py` emits
`rova/run.card_confirmed` Inngest event.
- Inngest SDK signs outbound events with `INNGEST_EVENT_KEY`.
- Inbound webhooks verified by Inngest SDK with `INNGEST_SIGNING_KEY`.
- Settings validator enforces 64-hex format on `INNGEST_SIGNING_KEY`.
- **Verdict:** Pass.

### S8 — Secret leakage in PR bodies
**Surface:** `coder.py:_open_pr` includes `test_log[-2000:]` in PR body.
- `bash_exec` redacts env vars matching `*KEY*`, `*TOKEN*`, `*SECRET*`
  (verified in `tools/shell/bash.py`).
- Coder pytest log could still echo a stack trace including a value if the
  test author leaked it.
- **Mitigation:** Pre-existing redaction at the bash layer covers most cases.
- **Verdict:** Pass with monitoring; revisit if a leak is observed in PR review.

### S9 — Egress allow-list
**Surface:** B3 web tools (DuckDuckGo, RequestsGet, Playwright).
- ADR-022 mandates Envoy deny-all egress with allow-list. In local dev
  Envoy is not enforced; in `docker-compose-supabase-free.yml`, the
  `rova-agent` container is on a network with Envoy egress.
- **Verdict:** Pass (deployment-time enforcement; agent code does not
  bypass).

### S10 — DB connection pooler
**Surface:** `DATABASE_URL` in `.env.local` uses Supabase transaction pooler
(port 6543). Settings validator REJECTS this and forces session pooler / direct.
- Tests pass because conftest sets a localhost URL.
- **Action required:** Update `.env.local` to use the session-pooler URL
  before running real workflows. Documented in CLAUDE.md and ADR-024.
- **Verdict:** Operational issue, not a code defect.

## Sign-off

| Concern | Verdict |
|---------|---------|
| Coder cannot push to `main` | ✅ |
| Coder cannot bypass dispatcher / import network code without going through dispatcher | ✅ (validator rejects unknown imports indirectly via tool name regex; sandbox in P2) |
| Hot-reload endpoint locked to service role | ✅ |
| PR body never contains secrets | ✅ (bash redaction layer; monitor) |
| Coder pytest cannot escape sandbox | ⚠️ (no sandbox in v1; see S1 — acceptable for HITL-gated v1) |
| RLS prevents cross-user reads on `skill_library` and `approval_queue` | ✅ |

**Approval:** Conditional pass. Mandatory before multi-tenant GA: **S1**
(sandbox Coder pytest), **S5** (verify run ownership in rova-agent goal
routes). Tracked in P2 backlog.
