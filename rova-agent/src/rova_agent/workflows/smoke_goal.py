"""
Smoke goal workflow — T-P0 skeleton test.

3-node LangGraph that:
  1. plan       — initialises run state, records thought
  2. llm_call   — calls LiteLLM to echo a greeting (rova-exec role)
  3. record_outcome — writes agent_observations row + marks run complete

This is NOT a product feature — it proves every piece of the stack is wired:
  - LangGraph state machine with Postgres checkpointer
  - LiteLLM call with required headers
  - agent_runs + agent_observations DB writes in same transaction
  - Langfuse trace visible

Called from the Inngest function triggered by POST /goal.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import TypedDict, Annotated

import structlog
from langgraph.graph import StateGraph, END
from langgraph.graph.message import add_messages

logger = structlog.get_logger(__name__)


# ── State ──────────────────────────────────────────────────────────────────────

class SmokeState(TypedDict):
    """Minimal state for the 3-node smoke goal graph."""
    run_id: str
    user_id: str
    prompt: str
    thought: str
    llm_response: str
    node: str  # current node name for observability


# ── Nodes ──────────────────────────────────────────────────────────────────────

async def plan_node(state: SmokeState) -> SmokeState:
    """
    Node 1: initialise run.
    Sets the agent_runs.current_node_id and current_thought in DB.
    """
    run_id = state["run_id"]
    user_id = state["user_id"]

    thought = f"Starting smoke goal for run {run_id[:8]}. Will echo a greeting via LiteLLM."

    logger.info("smoke.plan", run_id=run_id, thought=thought)

    # Update agent_runs: mark current node + thought
    await _update_run(
        run_id=run_id,
        node="plan",
        thought=thought,
        status="running",
    )

    return {
        **state,
        "thought": thought,
        "node": "plan",
    }


async def llm_call_node(state: SmokeState) -> SmokeState:
    """
    Node 2: call LiteLLM via rova-exec role.
    All required headers (x-rova-run-id, x-rova-user-id, x-rova-role) are set.
    """
    from rova_agent.llm import llm_chat

    run_id = state["run_id"]
    user_id = state["user_id"]
    prompt = state["prompt"]

    await _update_run(
        run_id=run_id,
        node="llm_call",
        thought="Calling LiteLLM rova-exec to generate greeting response.",
        status="running",
    )

    response = await llm_chat(
        run_id=run_id,
        user_id=user_id,
        role="rova-exec",
        messages=[
            {
                "role": "system",
                "content": (
                    "You are the Rova agent smoke-test. "
                    "Respond to the user's message with a short, friendly greeting. "
                    "Keep it under 50 words."
                ),
            },
            {"role": "user", "content": prompt},
        ],
        max_tokens=100,
        temperature=0.3,
    )

    logger.info("smoke.llm_call.done", run_id=run_id, response_len=len(response))

    return {
        **state,
        "llm_response": response,
        "node": "llm_call",
    }


async def record_outcome_node(state: SmokeState) -> SmokeState:
    """
    Node 3: write agent_observations + mark run complete.
    Both writes happen in the SAME transaction (PRINCIPLES.md §2 invariant).
    """
    from rova_agent.db import get_pool

    run_id = state["run_id"]
    user_id = state["user_id"]
    response = state["llm_response"]
    thought = state["thought"]

    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            # 1. Write agent_observations row
            obs_id = str(uuid.uuid4())
            await conn.execute(
                """
                INSERT INTO agent_observations
                  (id, run_id, node_name, thought, action, outcome, created_at)
                VALUES ($1, $2::uuid, $3, $4, $5, $6, $7)
                """,
                obs_id,
                run_id,
                "smoke_goal",
                thought,
                f"call_llm(prompt={state['prompt']!r})",
                response,
                datetime.now(timezone.utc),
            )

            # 2. Mark agent_runs done + clear wait_reason
            await conn.execute(
                """
                UPDATE agent_runs
                SET
                  status = 'done',
                  current_node_id = 'record_outcome',
                  current_thought = $2,
                  wait_reason = 'none',
                  updated_at = now()
                WHERE id = $1::uuid
                """,
                run_id,
                f"Smoke goal complete. LLM responded: {response[:100]}",
            )

    logger.info("smoke.record_outcome.done", run_id=run_id, obs_id=obs_id)

    return {
        **state,
        "node": "record_outcome",
    }


# ── Graph builder ──────────────────────────────────────────────────────────────

def build_smoke_graph():
    """Build (not compile) the smoke-goal StateGraph. Compile separately with a checkpointer."""
    builder = StateGraph(SmokeState)

    builder.add_node("plan", plan_node)
    builder.add_node("llm_call", llm_call_node)
    builder.add_node("record_outcome", record_outcome_node)

    builder.set_entry_point("plan")
    builder.add_edge("plan", "llm_call")
    builder.add_edge("llm_call", "record_outcome")
    builder.add_edge("record_outcome", END)

    return builder


# ── Main entrypoint ────────────────────────────────────────────────────────────

async def run_smoke_goal(
    *,
    run_id: str,
    user_id: str,
    prompt: str,
) -> dict:
    """
    Execute the smoke goal end-to-end with a Postgres checkpointer.

    The LangGraph thread_id is set to run_id so one run = one LangGraph thread
    (per ADR-020 durability design).

    Args:
        run_id: UUID of the agent_runs row (pre-created by /goal route).
        user_id: UUID of the user.
        prompt: The user's goal prompt.

    Returns:
        Final state dict from the graph.
    """
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
    from rova_agent.settings import get_settings

    settings = get_settings()

    async with await AsyncPostgresSaver.from_conn_string(
        settings.SUPABASE_DATABASE_URL,
    ) as checkpointer:
        # Ensure checkpointer tables exist (idempotent)
        await checkpointer.setup()

        graph = build_smoke_graph().compile(checkpointer=checkpointer)

        config = {"configurable": {"thread_id": run_id}}

        initial_state: SmokeState = {
            "run_id": run_id,
            "user_id": user_id,
            "prompt": prompt,
            "thought": "",
            "llm_response": "",
            "node": "",
        }

        logger.info("smoke.graph.starting", run_id=run_id)

        result = await graph.ainvoke(initial_state, config=config)

        logger.info("smoke.graph.complete", run_id=run_id)
        return result


# ── Helpers ────────────────────────────────────────────────────────────────────

async def _update_run(
    *,
    run_id: str,
    node: str,
    thought: str,
    status: str,
) -> None:
    """Update agent_runs observation columns (outside the side-effect transaction)."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE agent_runs
            SET
              current_node_id = $2,
              current_thought  = $3,
              status           = $4::agent_run_status,
              updated_at       = now()
            WHERE id = $1::uuid
            """,
            run_id,
            node,
            thought,
            status,
        )
