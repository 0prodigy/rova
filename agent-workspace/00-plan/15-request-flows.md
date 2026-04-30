# 15 — Request Flows

**Status:** Live reference (post-pivot 2026-04-25). Verifies actual wiring against the architecture doctrine in `agent-workspace/00-plan/10-architecture-v2.md` and ADR-020/024/026/028/030.

This doc traces every request flow as actually wired today. Citations are `path:line` against the working tree. Where a component is **referenced** but not actually wired, it is called out explicitly.

---

## 1. Component map

```
                 +-----------------------------+
                 |  Browser (Next 15 + RSC)    |
                 |  app/src/app/**             |
                 +--------------+--------------+
                                |  fetch()
                                v
+-----------------------------------------------------------+
|  Next.js (port 3000)  —  app/src/                         |
|                                                           |
|  middleware.ts ──> utils/supabase/middleware.ts           |
|     (Supabase session refresh + dev x-user-id fallback)   |
|                                                           |
|  app/api/**/route.ts  (Edge or Node runtime)              |
|     ├─ getUserIdOrDev()   lib/dev-auth.ts                 |
|     ├─ createServiceClient()   lib/supabase.ts            |
|     ├─ litellmChat()    lib/litellm.ts                    |
|     └─ rova-agent-client.ts (signed HMAC fetch)           |
+-----+--------------------+--------------------+-----------+
      |                    |                    |
      | (Postgres)         | (LLM)              | (Agent)
      v                    v                    v
+----------------+   +-----------+   +-----------------------+
|  Supabase      |   | LiteLLM   |   |  rova-agent (FastAPI) |
|  (compose)     |   | :4000     |   |  port 8000            |
|                |   |           |   |  rova-agent/src/      |
|  Postgres      |   | infra/    |   |   rova_agent/main.py  |
|   :54322       |   |  litellm/ |   |                       |
|  GoTrue        |   |  config   |   |  Routes:              |
|   :54321       |   |  .yaml    |   |    /goal              |
|  Storage       |   |           |   |    /api/goals/*       |
|  Realtime      |   |           |   |    /api/inngest/*     |
+----------------+   +-----+-----+   +----+---------+--------+
                           |              |         |
                           v              v         v
                 +------------------+  +-------+  +----------+
                 | Anthropic        |  |Inngest|  | Langfuse |
                 | OpenAI           |  | dev   |  | (OTel)   |
                 | Gemini           |  | :8288 |  | :3000    |
                 +------------------+  +-------+  +----------+

External tool egress (from rova-agent only):
  - boards-api.greenhouse.io       (greenhouse_search.py)
  - api.lever.co                   (lever_search.py)
  - <company>.myworkdayjobs.com    (workday_search.py)
  - linkedin.com (Playwright)      (linkedin_jobs_search.py)
  - Resend / SMTP                  (email_send.py)
  - GitHub via gh CLI              (tools/git/*)
```

**Caveats actually observed in code:**

- `app/src/lib/ai.ts:1-3` calls `generativelanguage.googleapis.com` and `api.openai.com/v1/chat/completions` *directly* — bypasses LiteLLM gateway. Used by `app/src/app/api/agent/chat/route.ts`. This violates ADR-024's "sole egress" rule for Next.js but is the only such offender; everything new (`lib/litellm.ts`) goes through the proxy.
- Inngest is wired in **rova-agent only** (`rova-agent/src/rova_agent/main.py:127-143`). The Next.js layer never calls `inngest.send` (verified by grep).
- Langfuse + OTel are booted in `rova-agent/src/rova_agent/observability/__init__.py` (referenced from `main.py:86`); Next.js does not export traces.

---

## 2. Auth flow

### 2a. Signup / signin (interactive)

```
Browser /login (page.tsx)
    │
    │  supabase.auth.signInWithOAuth({provider: "google"})
    │  app/src/app/login/page.tsx:45
    v
Google OAuth ── redirect ──> /auth/callback?code=...
    │
    v
app/src/app/auth/callback/route.ts:18
    supabase.auth.exchangeCodeForSession(code)
    │
    │  [if no profile row] insert into profiles(id,email,full_name,avatar_url)
    │  app/src/app/auth/callback/route.ts:37
    v
302 -> /jobright            (post-pivot landing)
```

Magic-link email flow follows the same callback path. Email/password code paths exist in `login/page.tsx` but resolve to the same `exchangeCodeForSession` mechanic.

### 2b. Session refresh (every request)

```
Any request matching middleware matcher (middleware.ts:9-11)
    │
    v
app/src/utils/supabase/middleware.ts:7
    createServerClient(NEXT_PUBLIC_SUPABASE_URL, ANON, {cookies})
    supabase.auth.getUser()        # refresh on the fly
    │
    │  Dev fallback (NODE_ENV != production):
    │    if x-user-id header present, treat as authenticated
    │    middleware.ts:41-44
    │
    │  Gate /dashboard and /jobright; redirect to /login if !user
    │  middleware.ts:61-68
    v
NextResponse.next() with refreshed session cookies
```

### 2c. API-route auth (`getUserIdOrDev`)

```
app/src/app/api/**/route.ts
    │
    v
getUserIdOrDev(req)              # app/src/lib/dev-auth.ts:37
    ├─ createClient(cookies()) → supabase.auth.getUser()
    │     return user.id if logged in
    └─ if NODE_ENV != "production" AND host startsWith localhost:
          return DEV_USER_ID = "00000000-0000-0000-0000-000000000001"
          (lib/dev-auth.ts:30)
```

The shared dev UUID is documented as a footgun (`lib/dev-auth.ts:11-22`) — every unauthenticated localhost session reads/writes the same row set.

The rova-agent FastAPI layer has **no auth middleware of its own**. The Next.js API routes inject `user_id` after `getUserIdOrDev` clears, and rova-agent trusts it. HMAC body signing is supported via `ROVA_AGENT_SERVICE_TOKEN` (`app/src/lib/rova-agent-client.ts:19`) but the goals routes (`app/src/app/api/goals/start/route.ts`) call rova-agent with a plain `fetch` and skip the signature.

---

## 3. Goal lifecycle flow

End-to-end happy path for `POST /api/goals/start` (Wave E1).

```
Browser
   │ POST /api/goals/start  body={goal_prompt, goal_kind, required_values}
   v
[Next.js]  app/src/app/api/goals/start/route.ts:10
   │  userId = getUserIdOrDev(req)
   │  fetch ROVA_AGENT_URL + /api/goals/start  body={...,user_id}
   v
[rova-agent]  rova-agent/src/rova_agent/routes/goals.py:209  start_goal()
   │
   │  pool = await get_pool()                  (asyncpg → Postgres :54322)
   │
   │  ─► INSERT INTO profiles                     (idempotent dev seed)
   │       routes/goals.py:217-224
   │
   │  ─► INSERT INTO agent_runs                   (status='running',
   │       routes/goals.py:225-242                 current_node_id='intake',
   │                                                plan=jsonb _demo_plan(kind),
   │                                                state.goal_kind, state.required_values)
   │
   │  ─► INSERT INTO approval_queue               (action_type='copy_paste_card',
   │       routes/goals.py:248-263                 status='pending', demo seed
   │                                                gated by ROVA_DEMO_MODE)
   │
   │  ─► Inngest emit  rova/goal.activated
   │       routes/goals.py:266-274
   │       (singleton client from inngest_client.py:30)
   │
   │  return {run_id, status:"running"}
   v
[Inngest dev :8288] dispatches event ──HTTP──> rova-agent /api/inngest
   │
   v
[rova-agent function]  workflows/goal_activated.py:23  goal_activated_handler
   │  step.run("drive-real-graph", _drive_real_graph(...))
   │
   v
_drive_real_graph()  workflows/goal_activated.py:71
   │  AsyncPostgresSaver.from_conn_string(DATABASE_URL)   ─► Postgres checkpointer
   │  graph = build_real_graph(checkpointer=...)          (agents/graph.py:197)
   │  state = make_initial_state(run_id,user_id,goal,goal_kind)
   │  graph.ainvoke(state, config={thread_id:run_id})
   │
   v
LangGraph node loop  (agents/graph.py)
   intake ─► planner ─► (researcher | executor | hitl_composer dispatcher)
                              │              │
                              v              v
                        tools/* via      tools/web,git,files
                        create_react_   memory,registry/*
                        agent              │
                              │            │
                              v            v
                        LiteLLM       Postgres / external HTTP
                        (rova_agent/llm.py:53 llm_chat)
                              │
                              v
                        UPSERT cards    INSERT INTO approval_queue
                        UPDATE run      UPDATE agent_runs.current_node_id
                                        INSERT INTO agent_observations
   │
   │  on hitl_composer:  interrupt() ──> graph paused, checkpoint persisted
   v
return {status:"awaiting_user", wait_reason, cards:N}

──────  meanwhile, frontend polls  ──────

Browser
   │ GET /api/goals/{id}/cards
   v
[Next.js]  app/src/app/api/goals/[id]/cards/route.ts:13
   │ getUserIdOrDev → fetch ROVA_AGENT_URL/api/goals/{id}/cards
   v
[rova-agent]  routes/cards.py:55  list_cards()
   │ SELECT … FROM approval_queue WHERE run_id=$1 AND action_type='copy_paste_card'
   │ → {cards:[…], pending_count}

──────  user clicks "I did it"  ──────

Browser
   │ POST /api/goals/{id}/cards/{card_id}/confirm  body={action:"i_did_it"}
   v
[rova-agent]  routes/cards.py:87  confirm_card()
   │ UPDATE approval_queue SET status='approved', confirm_action_card='i_did_it'
   │ Inngest emit  rova/run.card_confirmed
   v
[rova-agent function]  workflows/goal_activated.py:50  card_confirmed_handler
   │ AsyncPostgresSaver → graph.ainvoke(Command(resume={action}), thread_id=run_id)
   v
LangGraph resumes from interrupt → next plan-node
```

Auxiliary read endpoints:

- `GET /api/goals/{id}` summary  → `routes/goals.py:279`
- `GET /api/goals/{id}/plan`     → `routes/goals.py:310`  (returns `agent_runs.plan` jsonb)
- `GET /api/goals/{id}/steps`    → `routes/goals.py:343`  (reads `agent_observations`)

The Next.js mirrors at `app/src/app/api/goals/[id]/{cards,plan,steps}/route.ts` are thin proxies.

### Legacy `POST /goal` route

`rova-agent/src/rova_agent/routes/goal.py:38` is the **older** smoke-goal entry point, kept for back-compat. Inserts an `agent_runs` row and emits the `goal.submitted` event consumed by `workflows/smoke_goal_inngest.py:25`. No Next.js caller exercises it today; only `scripts/run-user-flow.sh`.

---

## 4. Jobright flows

All Jobright API routes live in `app/src/app/api/jobright/**` and run on the Node runtime (`runtime = "nodejs"`). All routes guard with `getUserIdOrDev` and use `createServiceClient()` (service-role key, bypasses RLS).

### 4a. Resume upload

```
Browser (jobright/resumes UI)
   │ POST /api/jobright/resumes  multipart{file, name?, is_primary?}
   v
app/src/app/api/jobright/resumes/route.ts:29
   │ getUserIdOrDev → userId
   │ if multipart:
   │   storagePath = `${userId}/${uuid}.${ext}`
   │   sb.storage.from("resumes").upload(storagePath, buf)   [Supabase Storage]
   │   if text/*: rawText = buf.toString("utf-8")
   │ atsScore = atsHeuristic(rawText)                        (route.ts:104)
   │ INSERT INTO user_resumes(user_id,name,source,storage_path,raw_text,
   │                          ats_score,is_primary)
   │ if is_primary: UPDATE user_resumes SET is_primary=false WHERE id != new.id
   │ return {resume}
```

Tables: `user_resumes`. Storage bucket: `resumes` (created in migration `033_jobright_tables.sql:93`).

`GET /api/jobright/resumes/[id]/route.ts` — fetch single. (Not opened above; symmetric pattern.)

### 4b. JD parse + match scoring

The `jd_parse`, `profile_match`, `resume_parse` capabilities are **not exposed as Next.js API routes**. They live as agent **tools** in `rova-agent/src/rova_agent/tools/registry/{jd_parse,profile_match,resume_parse}.py` and are invoked **only** by the LangGraph executor during a goal run.

Match scoring at the UI level uses **mock data**:

```
Browser → GET /api/jobright/matches?…
    app/src/app/api/jobright/matches/route.ts:13
        mockMatches() from lib/jobright-mock.ts
        client-side filter on remote/level/visa/salary
        → {matches, next_cursor, total}
```

`/api/jobright/matches/[id]/route.ts` returns single mock row.

DB tables: **none** (mocks). The "matcher pipeline ships in P5" comment is in `app/src/app/api/jobright/digest/route.ts:5`.

### 4c. Application tracker

```
Browser
   │ GET /api/jobright/applications
   v  app/src/app/api/jobright/applications/route.ts:12
       SELECT * FROM application_tracker WHERE user_id=$ ORDER BY updated_at DESC

Browser
   │ POST /api/jobright/applications {job_title,company,job_url,status,...}
   v  app/src/app/api/jobright/applications/route.ts:25
       INSERT INTO application_tracker(...,last_action_at=now())
       → {application}

Browser   GET/PATCH/DELETE /api/jobright/applications/[id]
       app/src/app/api/jobright/applications/[id]/route.ts
```

Chrome-extension-driven save:

```
Extension → POST /api/jobright/extension/save {url,title,company,jd_text}
   app/src/app/api/jobright/extension/save/route.ts:27
       SELECT raw_text FROM user_resumes WHERE user_id=$ AND is_primary=true
       fetch ROVA_AGENT_URL/api/goals/start  goal_kind="career"
                              required_values={job_url,resume,jd_text,...}
       INSERT INTO application_tracker(run_id, status='saved', notes=jd_text)
   → {ok, run_id, application}
   CORS: Access-Control-Allow-Origin: *      (route.ts:17)
```

Tables touched: `user_resumes` (read), `application_tracker` (write), `agent_runs` + `approval_queue` + `profiles` (via the rova-agent /api/goals/start side-effect).

### 4d. Digest

```
Browser
   │ GET /api/jobright/digest
   v  app/src/app/api/jobright/digest/route.ts:14
        followups   = SELECT id,job_title,company,status,next_action_due_at
                        FROM application_tracker
                        WHERE user_id=$1
                          AND next_action_due_at <= now()+24h
                          AND status NOT IN ('rejected','withdrawn')
        interviews  = SELECT … WHERE status='interview'
                        AND next_action_due_at <= now()+7d
        return {top_matches: mockMatches().slice(0,5), followups, interviews}
```

### 4e. Networking contacts

```
GET /api/jobright/contacts → SELECT * FROM networking_contacts ORDER BY relevance_score
                              merged with mockContacts()
POST /api/jobright/contacts → INSERT INTO networking_contacts(...)
   app/src/app/api/jobright/contacts/route.ts
```

### 4f. Email send

No Next.js API surface. Invoked from the LangGraph executor via the `EmailSend` tool (`rova-agent/src/rova_agent/tools/registry/email_send.py`). Provider preference: Resend → aiosmtplib → dry-run (writes JSON to `EMAIL_SENT_DIR` when `EMAIL_SAFE_MODE=True`).

### 4g. Salary

`app/src/app/api/jobright/salary/route.ts:13` — returns `{rows: []}` until the salary-data provider integration ships in P5. Stub.

---

## 5. Inngest event/function table

Inngest is wired only inside the **rova-agent** FastAPI process. No `inngest.send`/`inngest.createFunction` exists in the Next.js layer (verified via grep on `app/src`).

| Event name                  | Function (`fn_id`)     | Responsibility                                                         | Defined at                                                      |
|-----------------------------|------------------------|------------------------------------------------------------------------|-----------------------------------------------------------------|
| `goal.submitted`            | `smoke-goal`           | Legacy smoke goal — runs `run_smoke_goal()` LangGraph stub             | `rova-agent/src/rova_agent/workflows/smoke_goal_inngest.py:25`  |
| `rova/goal.activated`       | `goal-activated`       | Build real graph, drive to first interrupt, persist checkpoint         | `rova-agent/src/rova_agent/workflows/goal_activated.py:23`      |
| `rova/run.card_confirmed`   | `card-confirmed`       | Resume LangGraph thread on user card decision (i_did_it/skip/reject)   | `rova-agent/src/rova_agent/workflows/goal_activated.py:50`      |
| `rova/skill.request`        | (no Inngest binding)   | Module-level handler `handle_skill_request()` (called directly today)  | `rova-agent/src/rova_agent/inngest_handlers/skill_requested.py:16` |

Functions are mounted at `/api/inngest` in `rova-agent/src/rova_agent/main.py:127-143`. The Inngest client singleton lives at `rova-agent/src/rova_agent/inngest_client.py:30` (`get_client()`); a parallel definition in `workflows/__init__.py:23` exists for back-compat and refers to the same env config.

`rova/skill.request` is referenced in code paths that intend to use Inngest (Wave D1), but it is **not registered with `@client.create_function`**. The async `handle_skill_request` in `inngest_handlers/skill_requested.py` is invoked directly by callers today, not by Inngest.

Emitters (`client.send(...)`):

- `rova-agent/src/rova_agent/routes/goals.py:266-274`  → `rova/goal.activated`
- `rova-agent/src/rova_agent/routes/cards.py:122-129` → `rova/run.card_confirmed`
- `rova-agent/src/rova_agent/routes/goal.py:74-79`    → `goal.submitted`

---

## 6. Third-party SDK call surface

All routed through LiteLLM gateway except the legacy `lib/ai.ts` path.

| Caller (file:line)                                                       | SDK / endpoint                            | Routed via                          |
|--------------------------------------------------------------------------|-------------------------------------------|-------------------------------------|
| `rova-agent/src/rova_agent/llm.py:32`                                    | `openai.AsyncOpenAI`                      | LiteLLM proxy `:4000/v1`            |
| `app/src/lib/litellm.ts:38`                                              | `fetch /v1/chat/completions`              | LiteLLM proxy `:4000/v1`            |
| `app/src/lib/ai.ts:1-3` (used by `app/src/app/api/agent/chat/route.ts`)  | Gemini 2.0 Flash + OpenAI v1              | **Direct egress (ADR-024 violation)** |
| `rova-agent/src/rova_agent/embeddings.py`                                | (Gemini embeddings — see file)            | **Direct egress** (memory subsystem) |
| `rova-agent/src/rova_agent/memory/_gemini_compact.py`                    | Gemini compaction                         | **Direct egress**                   |
| `rova-agent/src/rova_agent/observability/__init__.py` (`langfuse`)       | Langfuse SDK (HTTP to LANGFUSE_HOST)      | Direct (intentional)                |
| `rova-agent/src/rova_agent/inngest_client.py:30`                         | `inngest` Python SDK                      | Inngest dev `:8288`                 |
| `rova-agent/src/rova_agent/tools/registry/greenhouse_search.py`          | `httpx → boards-api.greenhouse.io`        | Direct (Envoy egress allow-list)    |
| `rova-agent/src/rova_agent/tools/registry/lever_search.py`               | `httpx → api.lever.co`                    | Direct                              |
| `rova-agent/src/rova_agent/tools/registry/workday_search.py`             | `httpx → *.myworkdayjobs.com`             | Direct                              |
| `rova-agent/src/rova_agent/tools/registry/linkedin_jobs_search.py`       | Playwright → `linkedin.com`               | Direct                              |
| `rova-agent/src/rova_agent/tools/registry/email_send.py`                 | `httpx → api.resend.com` or `aiosmtplib`  | Direct (provider per env)           |
| `rova-agent/src/rova_agent/tools/git/*`                                  | `gh` CLI subprocess → `api.github.com`    | Direct                              |
| `rova-agent/src/rova_agent/tools/web/*`                                  | Playwright + httpx                        | Direct                              |
| `app/src/app/auth/callback/route.ts:18`                                  | `@supabase/ssr exchangeCodeForSession`    | Supabase GoTrue `:54321`            |
| `app/src/lib/supabase.ts createServiceClient()`                          | `@supabase/supabase-js`                   | Supabase REST `:54321`              |
| `app/src/lib/rova-agent-client.ts:26`                                    | `fetch + HMAC sign`                       | rova-agent `:8000`                  |

ADR-022 mandates Envoy egress deny-all + allow-list. Real-world enforcement is a deploy concern; the code paths above are the allow-list inputs.

---

## 7. DB tables touched

Postgres schema lives in `supabase/migrations/*.sql`. Tables actually exercised by current routes/services:

| Table                          | Defined at                                            | Read / write by                                                                                                                                                   |
|--------------------------------|-------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `profiles`                     | `migrations/20260418110000_001_baseline_schema.sql:7` | W: `app/src/app/auth/callback/route.ts:37`, `rova-agent/.../routes/goals.py:217`, `migrations/033_jobright_tables.sql:99`. R: middleware/auth utils.               |
| `goals`                        | `migrations/.../001_baseline_schema.sql:30`           | Pre-pivot legacy. Not touched by post-pivot routes.                                                                                                                |
| `agent_runs`                   | `migrations/.../005_agent_runs.sql:34`                | W: `routes/goals.py:225`, `routes/goal.py:53`. R: `routes/goals.py:283/315`.                                                                                       |
| `agent_steps`                  | `migrations/.../005_agent_runs.sql:75`                | Indirect via `approval_queue.step_id` FK. No direct route writes today.                                                                                            |
| `agent_observations`           | `migrations/.../006_agent_observations.sql:14`        | W: agents/observer + executor (LangGraph nodes). R: `routes/goals.py:347`.                                                                                         |
| `agent_memory_short` / `_long` | `migrations/.../007_agent_memory.sql:34/54`           | R/W: `rova-agent/.../memory/*.py`, tools `MemorySearchTool`/`MemoryWriteTool`.                                                                                     |
| `approval_queue`               | `migrations/.../008_approval_queue.sql:40`            | W: `routes/goals.py:248` (demo seed), `routes/cards.py:96` (status update), agents/hitl_composer. R: `routes/cards.py:58`.                                         |
| `agent_questions`              | `migrations/.../021_agent_questions.sql:32`           | R/W: HITL `ask_user` tool.                                                                                                                                         |
| `media_assets`                 | `migrations/.../022_media_assets.sql:53`              | Reserved for media pipeline. Not exercised by current Jobright surface.                                                                                            |
| `tool_registry`                | `migrations/.../026_generic_engine_v2.sql:77`         | R: `rova-agent/.../routes/tools.py`. Seeded via 026/028/029/030 migrations.                                                                                        |
| `skill_library`                | `migrations/.../026_generic_engine_v2.sql:143`        | R/W: SkillRecallTool, SkillPromoteTool.                                                                                                                            |
| `cross_user_skills`            | `migrations/.../026_generic_engine_v2.sql:196`        | R/W: skill promotion path.                                                                                                                                         |
| `skill_requests`               | `migrations/.../026_generic_engine_v2.sql:263`        | W: RequestSkillTool. R: `inngest_handlers/skill_requested.py`.                                                                                                     |
| `usage_events`                 | `migrations/.../009_usage_events.sql:28`              | Currently no live writer — `email_send.py` documents it skips this insert intentionally.                                                                           |
| `guardrail_events`             | `migrations/.../010_guardrail_events.sql:24`          | W: `rova-agent/.../guardrails/*`.                                                                                                                                  |
| `prompt_versions`              | `migrations/.../011_prompt_versions.sql:11`           | R: agents that load versioned system prompts.                                                                                                                      |
| `platform_adapter_state`       | `migrations/.../012_platform_adapters_state.sql:43`   | R/W: adapter providers when accelerators are connected (P5).                                                                                                       |
| `social_accounts`              | `migrations/.../002_social_accounts.sql:15`           | W: OAuth callbacks under `app/src/app/api/auth/{linkedin,instagram,facebook,twitter}`.                                                                             |
| `subscriptions`                | `migrations/.../003_subscriptions.sql:25`             | Pre-pivot billing. Not on the goal-completion path.                                                                                                                |
| `user_resumes`                 | `migrations/.../033_jobright_tables.sql:22`           | R/W: `app/src/app/api/jobright/resumes/route.ts`, `extension/save/route.ts:40`. R from rova-agent tools as raw input.                                              |
| `application_tracker`          | `migrations/.../033_jobright_tables.sql:38`           | R/W: `app/src/app/api/jobright/applications/route.ts`, `digest/route.ts`, `extension/save/route.ts`.                                                               |
| `networking_contacts`          | `migrations/.../033_jobright_tables.sql:56`           | R/W: `app/src/app/api/jobright/contacts/route.ts`.                                                                                                                 |
| LangGraph checkpointer tables  | `migrations/.../025_langgraph_checkpointer.sql`       | R/W: `AsyncPostgresSaver` in `workflows/goal_activated.py:99/121`.                                                                                                 |
| Storage bucket `resumes`       | `migrations/.../033_jobright_tables.sql:93`           | W: `app/src/app/api/jobright/resumes/route.ts:53` (multipart upload).                                                                                              |

RLS is enabled on the Jobright tables (migration `033_jobright_tables.sql:71-89`) keyed off `auth.uid()`. Today the API routes use the **service-role client** (`createServiceClient`), bypassing RLS — server-side `getUserIdOrDev` is the only enforcement.

---

## Appendix — files cited

- `rova-agent/src/rova_agent/main.py`
- `rova-agent/src/rova_agent/routes/{goal,goals,cards,tools,skills,admin,health}.py`
- `rova-agent/src/rova_agent/workflows/{goal_activated,smoke_goal_inngest,__init__}.py`
- `rova-agent/src/rova_agent/inngest_client.py`
- `rova-agent/src/rova_agent/inngest_handlers/skill_requested.py`
- `rova-agent/src/rova_agent/agents/graph.py`
- `rova-agent/src/rova_agent/llm.py`, `settings.py`
- `rova-agent/src/rova_agent/tools/__init__.py`
- `rova-agent/src/rova_agent/tools/registry/*.py`
- `app/src/middleware.ts`
- `app/src/utils/supabase/{client,server,middleware}.ts`
- `app/src/lib/{dev-auth,supabase,litellm,rova-agent-client,ai}.ts`
- `app/src/app/api/goals/**/route.ts`
- `app/src/app/api/jobright/**/route.ts`
- `app/src/app/auth/callback/route.ts`, `app/src/app/login/page.tsx`
- `supabase/migrations/*.sql`
