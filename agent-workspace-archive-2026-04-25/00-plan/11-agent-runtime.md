# Agent Runtime Spec (Agno, F-07 + F-08)

Status: LOCKED. Implementers (briefs 22-26) must conform. See ADR-001, ADR-002, ADR-005 and `05-research/agno-production-patterns-2026.md`.

## 1. AgentState (our row, not Agno's session)

One Postgres row per run, keyed by `run_id`. Agno's session state (message/tool history) is stored separately by Agno's `PostgresStorage` under `session_id = str(run_id)`. Our `AgentState` is the event-sourced domain state that survives across Inngest step boundaries.

```python
class AgentState(BaseModel):
    # identity
    run_id: UUID
    user_id: UUID
    goal: Literal["f07_linkedin_interview", "f08_instagram_collab"]
    params: dict

    # connected accounts snapshot
    accounts: dict[str, AccountRef]

    # work
    prospects: list[Prospect]
    sequences: list[OutreachStep]
    pending_actions: list[ActionRef]
    sent_actions: list[SentAction]

    # memory pulls (ephemeral, populated each tick)
    short_memory: list[MemoryItem]   # filled from Agno session read
    long_memory: list[MemoryItem]    # filled from pgvector

    # cost + guardrail counters
    tokens_used: int = 0
    usd_spent: float = 0.0
    guardrail_violations: int = 0

    # iteration
    tick: int = 0
    last_node: str | None
    next_wake_at: datetime | None
    status: Literal["running", "waiting_approval", "paused", "complete", "error"]
```

## 2. Agno Team-of-agents spec (F-07 — LinkedIn interviews)

F-07 is implemented as an **Agno `Team` in `coordinate` mode** with a leader that decides which specialist to call next, plus a thin wrapper of Inngest steps that handle scheduling + long pauses.

```python
from agno.agent import Agent
from agno.team import Team
from agno.models.google import Gemini
from agno.storage.postgres import PostgresStorage

def build_f07_team(storage: PostgresStorage, run_id: UUID, user_id: UUID) -> Team:
    discoverer = Agent(
        name="Recruiter Discoverer",
        model=Gemini(id="gemini-2.0-flash"),
        tools=[search_web, scrape_url, memory_read],
        description="Finds recruiters and hiring managers matching the user's target role.",
        instructions=load_prompt("goals/f07_linkedin_interview/discoverer"),
    )
    drafter = Agent(
        name="Outreach Drafter",
        model=Gemini(id="gemini-2.0-flash"),
        tools=[llm_draft, guardrail_check, memory_read],
        description="Writes personalised connection notes, warm-up comments, and follow-up DMs under strict character caps.",
        instructions=load_prompt("goals/f07_linkedin_interview/drafter"),
    )
    actor = Agent(
        name="Action Enqueuer",
        model=Gemini(id="gemini-2.0-flash"),
        tools=[approval_enqueue, memory_write, zernio_like, zernio_comment, zernio_send_dm],
        description="Enqueues drafts into the approval queue, or sends directly when auto_approve is set.",
        instructions=load_prompt("goals/f07_linkedin_interview/actor"),
    )
    return Team(
        name="F07 LinkedIn Interview Team",
        mode="coordinate",
        model=Gemini(id="gemini-2.0-flash"),
        members=[discoverer, drafter, actor],
        storage=storage,
        session_id=str(run_id),
        user_id=str(user_id),
        share_member_interactions=True,
        description="Runs one tick of the F-07 goal loop.",
        instructions=load_prompt("goals/f07_linkedin_interview/leader"),
    )
```

Stages (each stage = one Inngest step; one step invokes the Team once with a stage-specific prompt):

1. `prerequisites_check` — deterministic Python (no LLM). Checks accounts, profile completeness, budget.
2. `strategy_plan` (first tick only) — Team produces `OutreachStep[]`.
3. `discover_prospects` — Team called with "find 10 prospects matching params"; uses Tavily + Firecrawl.
4. `draft_warmup_actions` — Team produces like+comment drafts per prospect (with guardrail).
5. `draft_connection_notes` — Team produces 200-char deeplink notes per prospect.
6. `wait_for_approvals` — **no LLM**. Step ends and yields to Inngest; resume is triggered by `rova/run.approved` event.
7. `send_warmups` — Team uses zernio tools to like + comment.
8. `schedule_next_tick` — deterministic; `step.sleep_until(next_wake_at)`.
9. `follow_up_dm_dayN` — Team drafts + guardrails + enqueues DM for days 4 / 8 / 14 post-accept.
10. `outcome_ingest` — deterministic; pulls analytics via adapter, writes observations.
11. `learn` — Team reflects on outcomes; writes lessons to long-term memory.
12. `weekly_report` — on `tick % 7 == 0`.

## 3. F-08 Team (Instagram brand collab)

Same shape; different tools + prompts:
- `discover_prospects` → Instagram brand accounts via Tavily/Firecrawl niche search.
- `draft_warmup_actions` → follow + like last 2 posts + thoughtful comment via `zernio_follow`/`zernio_like`/`zernio_comment`.
- No deeplink leg; all DMs sent via `zernio_send_dm`.
- Follow-up cadence day 2 / 5 / 10.
- `outcome_ingest` → Meta Graph provider for Instagram analytics (per ADR-006).

## 4. Rehydrate → decide → act → persist → yield (canonical step fragment)

```python
@inngest_fn("f07_tick_step")
async def f07_tick_step(ctx, event):
    run_id = UUID(event.data["run_id"])
    stage = event.data["stage"]
    attempt = ctx.attempt

    # 1. REHYDRATE (idempotency short-circuit included)
    state = await load_agent_state(run_id)
    idem = f"{run_id}:{stage}:{attempt}"
    if await observation_exists(idem):
        return await replay_observation(idem)

    storage = PostgresStorage(
        table_name="agno_agent_sessions", schema="agno_sessions",
        db_url=DB_URL, mode="team", auto_upgrade_schema=False)
    team = build_f07_team(storage, run_id=run_id, user_id=state.user_id)

    # 2. DECIDE + ACT (Agno handles LLM + tools; tool_hooks enforce guardrails & cost)
    with langfuse_trace(run_id=run_id, stage=stage, attempt=attempt):
        result = await asyncio.to_thread(team.run, build_stage_prompt(state, stage))

    # 3. PERSIST (same txn: observation + usage + state update)
    async with pg_txn() as tx:
        await write_observation(tx, run_id, stage, idem, result)
        await bump_state(tx, run_id, stage, result)

    # 4. YIELD — emit next event or sleep
    await emit_next(state, stage, result)
```

Guarantees:
- If the step crashes after (2) but before (3), Inngest retries; (1) short-circuits only if the observation row exists, so the Agno call re-runs against the same rehydrated session (Agno's message history is append-only per session, so replays append new messages rather than losing old ones — we rely on our `idempotency_key` on every tool call to prevent duplicated external side-effects).

## 5. Tool contract (typed, Agno `@tool`)

See research §6. Every tool:

```python
from agno.tools import tool
from pydantic import BaseModel

class DMSendResult(BaseModel):
    platform_message_id: str
    cost_usd: float

@tool(
    name="zernio_send_dm",
    description="Send a platform DM via the adapter registry.",
    tool_hooks=[cost_meter_hook, otel_hook, observe_hook, idempotency_hook],
)
def zernio_send_dm(
    user_id: str, account_id: str, recipient: str, text: str, idempotency_key: str
) -> DMSendResult:
    """Send a DM via the active provider for (platform, dms)."""
    ...
```

Mandatory rules per tool (same as before):
1. `user_id` first; assert equality with session's user_id.
2. `cost_meter_hook` runs pre-call.
3. OTel span + (if LLM) Langfuse generation.
4. `usage_events` row written in the same txn as the side-effect.
5. `agent_observations` row with thought / action / outcome.
6. Raise `GuardrailViolation` when guardrail rejects output.

Tool catalogue unchanged in content (see brief 22).

## 6. Prompts

Agno uses three prompt slots per Agent: `description` (one sentence), `instructions` (terse, imperative list), and implicit system-prompt derived from member metadata inside a Team. Our `prompts/` tree now maps:

- `system/terse_agent.md` — baseline "never narrate, strict JSON output" clause appended to every Agent's `instructions`.
- `goals/<slug>/leader.md` — Team leader instructions.
- `goals/<slug>/discoverer.md`, `drafter.md`, `actor.md` — per-member instructions.
- `drafts/*.md`, `reflect/*.md`, `discover/*.md` — prompt templates invoked by `llm_draft` tool.

Versioning lives in `prompt_versions` table; registry scans directory at boot, upserts versions, serves active body.

Prerequisite checklist remains fail-closed (same as prior §6).

## 7. Safety / guardrail sequence

Unchanged:

```
1. llm_draft() -> candidate text
2. guardrail_check(text, type='toxicity')
3. guardrail_check(text, type='brand_safety')
4. if any !ok: write guardrail_events, inc counter, redraft once, else skip.
5. if ok: approval_enqueue or auto_send.
```

## 8. Memory read/write points

- Read at stage start — `memory_read` tool invoked by the leader pulls top-k long-term + compacted short-term.
- Write after `sent_actions` append — `memory_write` kind=`outcome`.
- Write after `learn` — kind=`lesson`.
- Write on user correction — kind=`correction`.

Short memory = Agno's session-held message history; auto-compacted by Agno. Long memory = `agent_memory_long` pgvector (our schema), accessed by `tools/memory.py` and surfaced into Agno via `AgnoMemoryAdapter`.

## 9. Storage config (Agno)

```python
from agno.storage.postgres import PostgresStorage

agent_storage = PostgresStorage(
    table_name="agno_agent_sessions",
    db_url=settings.SUPABASE_DB_URL,
    schema="agno_sessions",
    mode="agent",
    auto_upgrade_schema=False,   # migrations own DDL; see ADR-005 / research §3.3
)
team_storage = PostgresStorage(
    table_name="agno_team_sessions",
    db_url=settings.SUPABASE_DB_URL,
    schema="agno_sessions",
    mode="team",
    auto_upgrade_schema=False,
)
```

## 10. Inngest entry points

```
events:
  rova/run.started
  rova/run.tick
  rova/run.approved
  rova/run.rejected
  rova/run.cancelled
  rova/run.outcome_poll
durable fns:
  f07_run (dispatches stage-specific step)
  f08_run
  process_approval
  outcome_poll
  weekly_report_cron
  billing_reconcile_cron
  memory_hard_delete
```

Resume model: a graph-like loop is realised by one Inngest function per goal that inspects the stage field on the incoming event and calls the corresponding step body. After each step emits `rova/run.stage_done` with the next stage in metadata, the function ends, and Inngest dispatches the next step.

## 11. Cost-budget enforcement

Unchanged: `cost_meter.check(user_id, est_usd)` before every LLM/tool call. Overage raises `BudgetExceeded`; the step yields to a `pause_for_budget` stage which writes an observation + emits UI event.

## 12. Graph termination

- F-07: hard cap 90 days per run, 500 prospects.
- F-08: hard cap 60 days per run, 200 brands.
- At cap: run `learn` + `weekly_report`, set `status='complete'`.

## 13. Relationship to LangGraph (escape hatch)

We do not compile LangGraph graphs in v1. If a future goal requires typed branching across ≥5 paths with per-node checkpoints (see ADR-001), that goal's graph wraps inside a single Inngest function with `langgraph-checkpoint-postgres`. ADR required before adoption.
