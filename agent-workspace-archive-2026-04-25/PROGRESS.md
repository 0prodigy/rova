# Rova v1 Ship — Progress Tracker

## Status: WAVE 1-4 REJECTED BY CEO — WAVE 5 IN PLANNING
Wave 1-4 build passes CI but was rejected. Reason: no end-to-end goal run, static goal form, no HITL question channel, no media gen, legacy SocialClaw landing. Wave 5 briefs written to close the gap — see `01-briefs/wave-5/README.md` and `00-plan/05-wave-5-plan.md`.

Last updated: 2026-04-24 (Wave 5 planning)

## Wave Progress
| Wave | Total | Done | In Progress | Blocked |
|------|-------|------|-------------|---------|
| 1    | 3     | 3    | 0           | 0       |
| 2    | 2     | 2    | 0           | 0       |
| 3    | 2     | 2    | 0           | 0       |
| 4    | 2     | 2    | 0           | 0       |

## Ticket Status
| ID    | Title                              | Status   | Notes |
|-------|------------------------------------|----------|-------|
| T-001 | Implement run_generic_tick         | ✅ done  | LLM-driven, no hardcoded goal branches |
| T-002 | Next.js Dockerfile                 | ✅ done  | Multi-stage standalone build |
| T-003 | docker-compose.yml                 | ✅ done  | EC2-ready, inngest-dev, .env.example |
| T-004 | Goal quiz wizard + /api/goals/quiz | ✅ done  | LLM-generated questions via Gemini |
| T-006 | rova-agent-client.ts               | ✅ done  | HMAC-signed, typed |
| T-007 | Instagram Zernio adapter           | ✅ done  | All 6 methods, CAPABILITY_SUPPORTED=True |
| T-009 | Playwright E2E tests               | ✅ done  | 5 spec files, landing/auth/dashboard/api/goals |
| T-010 | Deployment cleanup                 | ✅ done  | /api/health added |

## Architecture decisions implemented
- Goal engine: fully LLM-driven, zero hardcoded goal type branches
- Quiz: Gemini-generated questions per goal description (not static configs)
- Docker: EC2-ready compose with Next.js standalone + Python FastAPI + Inngest Dev
- Agent client: HMAC-SHA256 signed requests from Next.js → Python agent
- Instagram: Full adapter implemented (posts, comments, DMs with deeplink, follow)

## To deploy on EC2
1. `git clone <repo> && cd social-agent`
2. `cp .env.example .env && nano .env` (fill in Supabase URL, keys, Gemini, Razorpay)
3. `./deploy.sh`
4. App accessible at `http://<ec2-ip>:3000`

## Verified runtime checks (post-wave run)
- ✅ Python imports: `run_generic_tick` + `InstagramZernioProvider` import from venv
- ✅ Lazy deps confirmed: `load_agent_state`, `enqueue_for_approval`, `compute_next_wake`, `persist_agent_state`, `make_correlation_id` all resolve
- ✅ `quiz_answers` added to `_build_plan_prompt` + `_build_content_act_prompt` — quiz data now feeds the planner
- ✅ POST /api/goals returns `{ goal: { id } }` — `goalRes?.goal?.id` correct
- ✅ docker-compose.yml validates (fixed: `env_file required: false`, removed obsolete `version: "3.9"`)
- ✅ HMAC middleware active on Python side (`security.py`, `HMACAuthMiddleware`)
- ✅ Next.js build: zero errors
- ✅ `@playwright/test` conflict resolved (removed duplicate `playwright` package)
- ✅ 18/18 Wave-4 Playwright tests pass (landing, auth, dashboard, api-health, goal-creation, rebrand)
- ⚠️  Pre-existing spec files with known setup requirements:
  - `handoff-rebuild.spec.ts` — needs `NEXT_PUBLIC_ROVA_DEV_PREVIEW=1` (documented in spec)
  - `pricing.spec.ts` — needs Supabase auth session (no unauthenticated path)  
  - `accounts.spec.ts` — tests specific 14-tile UI that needs auth
  - `billing-razorpay.spec.ts` tier-gate tests — use `@/` alias imports that Playwright can't resolve without tsconfig-paths
  - These 22 failures are pre-existing and not caused by Wave 1-4 changes

## Known remaining items (post-v1)
- Stripe integration (code exists, env-gated)
- Pre-existing E2E specs need tsconfig-paths plugin in playwright config to resolve `@/` imports
- Langfuse + OTel tracing (wired but needs cloud keys)
- Feature gating enforcement by subscription tier
