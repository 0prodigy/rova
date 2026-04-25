"""
Learner expert agent (C7).

Post-tick (lightweight) and post-goal (full) extraction passes. Writes one row
to skill_library with status='generated', scope='user'. Never auto-promotes.

The embedding is computed via the existing OpenAIEmbeddings (1536-dim) used by
B4 memory tools. If the embeddings provider is unavailable, the row is written
with a NULL embedding (still queryable by goal_type).
"""
from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

import structlog

from rova_agent.agents.base import BaseExpertAgent
from rova_agent.agents.state import GoalState

logger = structlog.get_logger(__name__)

PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "learner.v1.md"


def _load_prompt() -> str:
    text = PROMPT_PATH.read_text()
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            return parts[2].strip()
    return text.strip()


def _extract_json(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    return json.loads(text)


class LearnerError(ValueError):
    pass


def _validate_skill(skill: dict, *, observed_tools: set[str]) -> None:
    if skill.get("skip"):
        return
    for k in ("title", "description", "goal_type", "plan_template", "required_tools"):
        if k not in skill:
            raise LearnerError(f"skill missing {k!r}")
    if not isinstance(skill["plan_template"], list) or not skill["plan_template"]:
        raise LearnerError("plan_template must be a non-empty list")
    bad = [t for t in skill["required_tools"] if t not in observed_tools]
    if bad and observed_tools:
        # Lenient: allow but warn — production allows tools the agent could discover.
        logger.warning("learner.required_tools_unobserved", missing=bad)


class Learner(BaseExpertAgent):
    name = "learner"
    role = "rova-classify"
    max_iters = 2

    def __init__(
        self,
        *,
        llm_chat_fn=None,
        embed_fn=None,
        persist_fn=None,
    ) -> None:
        if llm_chat_fn is None:
            from rova_agent.llm import llm_chat
            llm_chat_fn = llm_chat
        self._llm = llm_chat_fn
        self._embed = embed_fn
        self._persist = persist_fn or _persist_skill

    async def run(self, state: GoalState) -> GoalState:
        history = state.get("history", [])
        if not history:
            return state

        observed_tools: set[str] = set()
        for h in history:
            tc = h.get("tool_call") or {}
            if tc.get("tool"):
                observed_tools.add(tc["tool"])

        # Compact history view for prompt
        compact = [
            {
                "agent": h.get("agent"),
                "thought": (h.get("thought") or "")[:120],
                "tool": (h.get("tool_call") or {}).get("tool"),
                "ok": (h.get("outcome") or {}).get("ok"),
            }
            for h in history[-30:]
        ]
        system = _load_prompt()
        user = (
            f"goal_kind: {state.get('goal_kind')!r}\n"
            f"goal_prompt: {state['goal_prompt']!r}\n"
            f"history (last 30): {json.dumps(compact, default=str)[:6000]}\n"
            f"observed_tools: {sorted(observed_tools)}\n"
            "Output the skill JSON."
        )

        last_err: str | None = None
        skill: dict | None = None
        for attempt in range(self.max_iters):
            try:
                content = await self._llm(
                    run_id=state["run_id"], user_id=state["user_id"], role="rova-classify",
                    messages=[{"role": "system", "content": system},
                              {"role": "user", "content": user}],
                    max_tokens=1024, temperature=0.2,
                )
                parsed = _extract_json(content)
                _validate_skill(parsed, observed_tools=observed_tools)
                skill = parsed
                break
            except (json.JSONDecodeError, LearnerError) as e:
                last_err = f"{type(e).__name__}: {e}"
                logger.warning("learner.retry", attempt=attempt + 1, error=last_err)

        if skill is None:
            return {
                **state,
                "history": history + [{
                    "step_id": f"learner-{state.get('tick', 0)}",
                    "agent": "learner",
                    "thought": (f"learner failed: {last_err}")[:200],
                    "tool_call": None,
                    "outcome": {"action_id": "learner", "ok": False, "value": None,
                                 "error": last_err, "elapsed_ms": 0},
                    "kpi_delta": {"skills_generated": 0.0},
                    "ts": datetime.now(timezone.utc).isoformat(),
                }],
            }

        if skill.get("skip"):
            return {
                **state,
                "history": history + [{
                    "step_id": f"learner-{state.get('tick', 0)}",
                    "agent": "learner",
                    "thought": (f"skipped: {skill.get('reason') or 'no pattern'}")[:200],
                    "tool_call": None,
                    "outcome": {"action_id": "learner", "ok": True,
                                 "value": {"skipped": True}, "error": None, "elapsed_ms": 0},
                    "kpi_delta": {"skills_generated": 0.0},
                    "ts": datetime.now(timezone.utc).isoformat(),
                }],
            }

        # Compute embedding (best-effort)
        embedding = None
        if self._embed is not None:
            try:
                embedding = await self._embed(skill["title"] + "\n" + skill["description"])
            except Exception as e:
                logger.warning("learner.embed_failed", error=str(e))

        skill_id = str(uuid.uuid4())
        try:
            await self._persist(
                skill_id=skill_id, user_id=state["user_id"], skill=skill,
                embedding=embedding,
            )
            ok = True
            err = None
        except Exception as e:
            logger.warning("learner.persist_failed", error=str(e))
            ok = False
            err = f"{type(e).__name__}: {e}"

        return {
            **state,
            "learned_patterns": list(state.get("learned_patterns", []))
                                + [{"id": skill_id, "title": skill["title"],
                                    "goal_type": skill["goal_type"]}],
            "history": history + [{
                "step_id": f"learner-{state.get('tick', 0)}",
                "agent": "learner",
                "thought": (f"Generated skill: {skill['title']}")[:200],
                "tool_call": None,
                "outcome": {"action_id": skill_id, "ok": ok,
                             "value": {"skill_id": skill_id} if ok else None,
                             "error": err, "elapsed_ms": 0},
                "kpi_delta": {"skills_generated": 1.0 if ok else 0.0},
                "ts": datetime.now(timezone.utc).isoformat(),
            }],
        }


async def _persist_skill(*, skill_id: str, user_id: str, skill: dict, embedding) -> None:
    """Insert into skill_library with status='generated', scope='user'."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO skill_library
              (id, user_id, goal_type, title, description,
               embedding, plan_template, required_tools,
               status, scope, last_used_at, created_at)
            VALUES
              ($1::uuid, $2::uuid, $3, $4, $5,
               $6, $7::jsonb, $8::text[],
               'generated', 'user', now(), now())
            """,
            skill_id, user_id, skill["goal_type"], skill["title"], skill["description"],
            embedding,  # asyncpg + pgvector: pass list[float] or None
            json.dumps(skill["plan_template"]),
            list(skill.get("required_tools") or []),
        )
