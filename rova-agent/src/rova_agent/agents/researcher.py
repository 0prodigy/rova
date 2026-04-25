"""
Researcher expert agent (C3).

Wraps a small ReAct-style loop using a subset of tools:
  - web_search (DuckDuckGo / Tavily if available)
  - web_fetch
  - web_browse_* (Playwright)
  - memory_search, memory_write

Inputs: a single plan node with intent (research question).
Output: state.history[*].outcome.value.findings = [{topic, sources, summary}]

Implementation note: rather than re-implementing tool-calling from scratch we
delegate to LangGraph's prebuilt create_react_agent with a filtered TOOLS list,
seeded with the researcher prompt + the node intent. Tool/LLM call budgets are
enforced by limiting recursion + max_iterations.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable

import structlog
from langchain_core.tools import BaseTool

from rova_agent.agents.base import BaseExpertAgent
from rova_agent.agents.state import GoalState

logger = structlog.get_logger(__name__)

PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "researcher.v1.md"

RESEARCHER_TOOL_PREFIXES = (
    "web_search",
    "web_fetch",
    "web_browse_",
    "memory_search",
    "memory_write",
    "duckduckgo",
    "tavily",
    "navigate_browser",
    "extract_text",
    "extract_hyperlinks",
    "get_elements",
    "current_webpage",
    "click_element",
    "previous_webpage",
)


def _load_prompt() -> str:
    text = PROMPT_PATH.read_text()
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            return parts[2].strip()
    return text.strip()


def _filter_tools(tools: Iterable[BaseTool]) -> list[BaseTool]:
    out: list[BaseTool] = []
    for t in tools:
        n = (t.name or "").lower()
        if any(n.startswith(p) for p in RESEARCHER_TOOL_PREFIXES):
            out.append(t)
    return out


def _extract_findings(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    try:
        obj = json.loads(text)
    except json.JSONDecodeError:
        # Try to recover a top-level {findings:[...]} from prose
        match = re.search(r'\{\s*"findings"\s*:\s*\[.*?\]\s*\}', text, re.DOTALL)
        if not match:
            return {"findings": [], "ok": False, "reason": "non_json_response"}
        obj = json.loads(match.group(0))
    obj.setdefault("findings", [])
    obj.setdefault("ok", True)
    return obj


class Researcher(BaseExpertAgent):
    name = "researcher"
    role = "rova-exec"
    max_iters = 6

    def __init__(
        self,
        *,
        tools: list[BaseTool] | None = None,
        react_runner=None,
    ) -> None:
        if tools is None:
            from rova_agent.tools import TOOLS
            tools = _filter_tools(TOOLS)
        self._tools = tools
        # react_runner: callable(messages, tools, run_id, user_id) -> str
        # Defaults to the live LangGraph ReAct agent at first use.
        self._react_runner = react_runner

    async def _run_react(self, *, system: str, user: str, run_id: str, user_id: str) -> str:
        if self._react_runner is not None:
            return await self._react_runner(
                system=system, user=user, tools=self._tools,
                run_id=run_id, user_id=user_id,
            )
        # Lazy default — production path uses LangChain's create_agent with a
        # ChatOpenAI that targets the LiteLLM proxy.
        from langchain_openai import ChatOpenAI
        from langgraph.prebuilt import create_react_agent
        from rova_agent.settings import get_settings

        settings = get_settings()
        llm = ChatOpenAI(
            base_url=settings.LITELLM_BASE_URL + "/v1",
            api_key=settings.LITELLM_MASTER_KEY,
            model="rova-exec",
            temperature=0.2,
            default_headers={
                "x-rova-run-id": run_id,
                "x-rova-user-id": user_id,
                "x-rova-role": "rova-exec",
            },
        )
        graph = create_react_agent(llm, self._tools)
        result = await graph.ainvoke(
            {"messages": [{"role": "system", "content": system},
                          {"role": "user", "content": user}]},
            config={"recursion_limit": self.max_iters * 2},
        )
        msgs = result.get("messages", [])
        last = msgs[-1] if msgs else None
        return getattr(last, "content", "") if last is not None else ""

    async def run(self, state: GoalState) -> GoalState:
        cur_id = state.get("current_node_id")
        node = next((n for n in state.get("plan", []) if n["id"] == cur_id), None)
        intent = (node or {}).get("intent", state["goal_prompt"])

        system = _load_prompt()
        user = f"Research question: {intent!r}\nReturn JSON object {{findings: [...]}} on the final turn."

        try:
            text = await self._run_react(
                system=system, user=user,
                run_id=state["run_id"], user_id=state["user_id"],
            )
            payload = _extract_findings(text)
        except Exception as e:
            logger.exception("researcher.error", error=str(e))
            payload = {"findings": [], "ok": False, "reason": f"{type(e).__name__}: {e}"}

        ok = bool(payload.get("ok", True)) and bool(payload.get("findings"))
        step = {
            "step_id": f"researcher-{state.get('tick', 0)}",
            "agent": "researcher",
            "thought": (f"Research: {intent}"[:200]),
            "tool_call": None,
            "outcome": {
                "action_id": f"researcher-out-{state.get('tick', 0)}",
                "ok": ok,
                "value": payload,
                "error": None if ok else str(payload.get("reason")),
                "elapsed_ms": 0,
            },
            "kpi_delta": {"findings": float(len(payload.get("findings") or []))},
            "ts": datetime.now(timezone.utc).isoformat(),
        }
        return {
            **state,
            "history": state.get("history", []) + [step],
            "tick": state.get("tick", 0) + 1,
        }
