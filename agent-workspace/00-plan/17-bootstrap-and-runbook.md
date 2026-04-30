# 17 — Bootstrap & Runbook

Last updated: 2026-04-30 (post 6-fleet wave 1+2 push).

This doc is **what you need to do, in order, to take this branch from "code on disk"
to "real DB rows in production".** It lives alongside the prod release checklist
(`16-prod-release-checklist.md`) — that doc is the gate; this one is the script.

---

## 0. What landed in this push

- **Two product surfaces** on one shared control plane:
  - `/jobright` — career goal-runner (formerly Goalrunner). Resume upload → portal scan
    → 10-dim A-F scoring → STAR story bank → ATS-tailored PDF → application kanban →
    negotiation script.
  - `/creator` — NEW social/content product. Brand voice profile → swipe file →
    per-platform post composer → 10-dim content scoring → schedule kanban → brand-collab
    pitch tracker → analytics.
- **Career-ops patterns imported** from https://github.com/santifer/career-ops (MIT).
  ~80 real curated companies seeded in `companies` table; 10-dim scoring rubric;
  STAR story bank pattern; ATS PDF template; canonical state vocabulary.
- **ADR-024 closed** — every Gemini/OpenAI/Anthropic call goes through LiteLLM.
- **Real ingestion path** — Greenhouse + Lever public APIs populate `jobs` table; on
  resume upload, Inngest event triggers match scoring; `/api/jobright/match` runs
  10-dim scoring per job and persists `match_scores` + `score_runs` + `score_dimensions`.
- **Adzuna salary integration** replacing the empty stub.
- **Legacy cleanup** — `/dashboard/**` and pre-pivot social OAuth routes deleted.
- **Inngest scheduled jobs** — `integrity_cron` (hourly dedupe + status normalize +
  follow-up nudge), `rova/skill.request` registered.

Migrations added (in apply order): 034 (scoring engine) → 035 (pattern_bank) → 036
(career portals seed) → 036b (jobs + match_scores) → 037 (creator tables) → 038
(tool_registry category fixup) → 039 (register 9 new tools).

---

## 1. Required env vars

Copy `app/.env.example` → `app/.env.local`. Fill these (others are optional):

### 1.1 Hard requirements (boot fails without these)

| Var | Source | Notes |
|---|---|---|
| `DATABASE_URL` | Supabase session-pooler URL | NOT the direct 5432, NOT the transaction-pooler 6543. Format: `postgresql://postgres.<ref>:<pwd>@aws-0-<region>.pooler.supabase.com:5432/postgres` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Public, browser-safe |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key | Public |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role secret | Server-only. NEVER ship to browser |
| `ANTHROPIC_API_KEY` | https://console.anthropic.com | Or `OPENAI_API_KEY` (one is enough) |
| `PG_CRYPT_KEY` | `openssl rand -hex 32` | 32-byte hex secret for `pgp_sym_encrypt` of BYOK user_llm_keys (W2-T1, migration 003). MUST be set in BOTH `app/.env.local` AND `rova-agent/.env.local`. Rotating it invalidates every stored user key — there is no automated re-encryption path; users will need to re-paste keys. |

### 1.2 LiteLLM proxy (sole LLM egress; ADR-024)

| Var | Default | Notes |
|---|---|---|
| `LITELLM_BASE_URL` | `http://litellm:4000` | Internal docker-compose URL |
| `LITELLM_MASTER_KEY` | `sk-rova-local-master` | **MUST rotate before prod** |
| `OPENAI_API_KEY` | — | LiteLLM uses this for embeddings via `text-embedding-3-small` |
| `GEMINI_API_KEY` | — | LiteLLM uses this for `text-embedding-004` (memory) |

### 1.3 Inngest (workflow trigger)

| Var | Default | Notes |
|---|---|---|
| `INNGEST_BASE_URL` | `http://inngest-dev:8288` | docker-compose internal |
| `INNGEST_SIGNING_KEY` | required for prod | dev mode tolerates absence |
| `INNGEST_EVENT_KEY` | `local-event-key` | **rotate for prod** |

### 1.4 Optional accelerators (graceful-fail when unset)

| Var | Where it's used | Behavior when unset |
|---|---|---|
| `ADZUNA_APP_ID` + `ADZUNA_APP_KEY` | `/api/jobright/salary` | Returns `{rows: [], requires_setup: true, hint: "..."}` |
| `RESEND_API_KEY` | `email_send` agent tool | Falls back to aiosmtplib then dry-run |
| `LANGFUSE_*` | observability | Tracing disabled, app keeps running |

### 1.5 Dev-only — must be UNSET in prod

- `NEXT_PUBLIC_DEV_USER_ID` — empty string in prod
- `x-user-id` header injection — strip at edge LB

---

## 2. Bring up the stack (local dev)

```bash
# 2.1 — Start Supabase (Postgres + GoTrue + Storage + pgvector + Inbucket)
supabase start

# 2.2 — Apply all migrations (including the 7 new ones from this push)
supabase db reset --no-seed

# 2.3 — Copy keys from `supabase status` output into app/.env.local
supabase status

# 2.4 — Start docker-compose for LiteLLM + Inngest + Langfuse
docker compose up -d litellm inngest-dev langfuse-web

# 2.5 — Start the rova-agent FastAPI worker
cd rova-agent && uv run uvicorn rova_agent.main:app --reload --port 8000 &

# 2.6 — Start the Next.js dashboard
cd app && npm install && npm run dev
```

Open http://localhost:3000.

---

## 3. End-to-end smoke flow (real data, no fixtures)

### 3.1 Career product (/jobright)

1. **Sign up** at `http://localhost:3000/login?intent=signup`. Magic-link email lands in
   Inbucket at `http://localhost:54324`.
2. **Onboard** — upload a real resume PDF. Parse + storage write happen automatically.
3. **Ingest jobs** — on `/jobright`, click **"Ingest jobs from portals"**. The script
   hits Greenhouse + Lever public APIs for each `companies` row with a token/slug.
   ~80 companies → typically 500-2000 `jobs` rows on first run.
4. **Run match scoring** — click **"Run match now"**. LLM-backed 10-dim scoring against
   your primary resume; persists `match_scores`, `score_runs`, `score_dimensions`. ~60s
   for 100 jobs at 5-way concurrency.
5. **View matches** — `/jobright/matches` now shows ranked feed with A-F grades.
6. **Click a match** — `/jobright/matches/[id]` shows the 10-dim breakdown table.
7. **Generate tailored PDF** — kanban card → "Download tailored PDF". Real Playwright
   render through career-ops `cv-template.html`.
8. **STAR stories** — `/jobright/interview-prep`. Add a story; semantic recall surfaces
   it on future evaluations.
9. **Salary** — `/jobright/salary` (set `ADZUNA_*` to see real percentile rows).
10. **Negotiation** — Salary page → "Negotiation script generator" → real LiteLLM-backed
    script.

### 3.2 Creator product (/creator)

1. From `/creator`, **complete onboarding** — pick brand archetype, niches, paste 3-5
   sample posts (LLM extracts voice attributes), set cadence + goals.
2. **Compose** — `/creator/composer`. Pick topic + platforms (LinkedIn / X / IG / TikTok
   / Threads / YouTube / Bluesky / Reddit). Generate per-platform drafts. Score them
   (10-dim creator_v1 rubric: hook strength, CTA, voice match, virality, brand safety,
   format fit, hashtag relevance, length, novelty, engagement prediction).
3. **Schedule** — pick `scheduled_for`, status moves to `scheduled`, Inngest event
   queued.
4. **Swipe file** — `/creator/swipe`. Paste a high-performing post URL → ingested into
   `pattern_bank` with embedding. "Adapt to my voice" generates a derived draft.
5. **Brand collab** — `/creator/collabs`. New collab → "Generate pitch" runs LLM-backed
   outreach script. Pitch thread is appendable.

---

## 4. Known follow-ups (queued for next pass)

- LangGraph node implementations for the 5 new goal kinds (`creator_setup`,
  `creator_compose`, `creator_adapt_post`, `creator_schedule_post`, `portal_scan`).
  UI emits them, plan dispatcher returns plans, but the actual node code that runs
  each plan step is queued for an agent-fleet pass.
- Drag-and-drop on `/creator/calendar` (currently status-button advance).
- Orphan link in `app/src/app/page.tsx:103/400` (legacy `/dashboard/pricing`) and dead
  `app/src/app/auth/social-callback/route.ts` — pre-pivot leftovers, sweep next.
- 17 pre-existing lint errors in `useApi.ts` and `user-avatar-menu.tsx` — separate
  cleanup ticket.
- Recruiter wedge product (`/recruiter`) — research memo recommended this as the
  highest-EV solopreneur monetization play. Not yet built.

---

## 5. Validation gates before tagging a release

Run all of these and confirm exit-0 / green:

```bash
cd app && npm run build               # exit 0
cd app && npm run lint                # only pre-existing untouched-file errors
cd rova-agent && uv run pytest -q     # 273 passed
grep -rn "generativelanguage.googleapis.com\|api.openai.com\|api.anthropic.com" app/src rova-agent/src
                                       # zero hits = ADR-024 closed
supabase db reset --no-seed           # all 7 new migrations apply clean
```

Then run the smoke flow in §3 against a fresh DB. If any step regresses, roll back
before tagging.

---

## 6. Production deployment delta

For real production (vs local dev), additionally:

- Rotate `LITELLM_MASTER_KEY` and `INNGEST_EVENT_KEY` away from defaults.
- Set Supabase to use the session-pooler URL (port 5432, not 6543).
- Strip `x-user-id` header at the load balancer.
- Wire health endpoints into uptime monitor (see §6 of `16-prod-release-checklist.md`).
- Configure Envoy egress allow-list per ADR-022.
- Set `NODE_ENV=production` so dev-auth fallbacks short-circuit.
