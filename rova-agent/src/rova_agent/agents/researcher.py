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
        # Lazy default. Two paths:
        #   1. BYOK: user has a personal LLM key — call provider directly
        #      (matches llm_chat() doctrine; needed on bare-metal where no
        #      LiteLLM container is running).
        #   2. Fallback: LiteLLM proxy (docker / system-key path).
        from langgraph.prebuilt import create_react_agent
        from rova_agent.byok import _model_for, fetch_user_key
        from rova_agent.settings import get_settings

        settings = get_settings()
        # Treat researcher's ReAct loop like a planning role — pick the more
        # capable model (gpt-4o / claude-sonnet) per byok._model_for.
        role = "rova-plan"
        llm = None
        if settings.PG_CRYPT_KEY and user_id:
            try:
                user_key = await fetch_user_key(user_id, settings.PG_CRYPT_KEY)
            except Exception as exc:
                logger.warning("researcher.byok.fetch_failed", err=str(exc))
                user_key = None
            if user_key is not None:
                model = _model_for(user_key.provider, role)
                if user_key.provider == "openai":
                    from langchain_openai import ChatOpenAI
                    llm = ChatOpenAI(
                        model=model, api_key=user_key.key,
                        temperature=0.2,
                    )
                elif user_key.provider == "anthropic":
                    from langchain_anthropic import ChatAnthropic
                    llm = ChatAnthropic(
                        model=model, api_key=user_key.key,
                        temperature=0.2,
                    )
                elif user_key.provider == "gemini":
                    try:
                        from langchain_google_genai import ChatGoogleGenerativeAI
                        llm = ChatGoogleGenerativeAI(
                            model=model, google_api_key=user_key.key,
                            temperature=0.2,
                        )
                    except ImportError:
                        logger.warning("researcher.byok.gemini_missing_pkg")
                        llm = None
                logger.info("researcher.byok.routed", provider=user_key.provider,
                             model=model, run_id=run_id)
        if llm is None:
            from langchain_openai import ChatOpenAI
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

        # W2-T2 fix: deterministic fleet plans set node.tool on researcher
        # nodes (e.g. memory_search). Honor the preset tool — call it directly
        # via the registry + arg builder. This skips the ReAct loop (which
        # would otherwise spin up ChatOpenAI against LITELLM_BASE_URL and die
        # on bare-metal stacks where the litellm container isn't running).
        preset_tool = (node or {}).get("tool") if node else None
        if preset_tool:
            payload = await self._invoke_preset_tool(
                tool_name=preset_tool, state=state,
            )
            return self._append_step(state, intent, payload)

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

        return self._append_step(state, intent, payload)

    async def _invoke_preset_tool(self, *, tool_name: str, state: GoalState) -> dict:
        """Call a preset tool directly (no ReAct, no LLM).

        Returns a researcher-shaped payload {findings, ok, reason} so the rest
        of the loop (observer, critic) sees a normal researcher step. For
        non-`memory_search` tools the raw tool result is wrapped under
        `findings: [{topic, summary, sources}]` for compatibility.
        """
        from rova_agent.agents.executor_args import build_args
        from rova_agent.tools import TOOLS

        tools_by_name = {t.name: t for t in TOOLS}
        tool = tools_by_name.get(tool_name)
        if tool is None:
            return {"findings": [], "ok": False,
                    "reason": f"unknown_tool:{tool_name}"}

        args = build_args(tool_name, dict(state)) or {}
        # Inject identity context (matches Executor._invoke_and_record).
        try:
            schema = getattr(tool, "args_schema", None)
            fields = getattr(schema, "model_fields", {}) if schema else {}
        except Exception:
            fields = {}
        for k, v in (("run_id", state["run_id"]), ("user_id", state["user_id"])):
            if k in fields:
                args[k] = v

        try:
            if hasattr(tool, "ainvoke"):
                result = await tool.ainvoke(args)
            else:
                result = tool.invoke(args)
        except Exception as e:
            logger.exception("researcher.preset_tool.error",
                              tool=tool_name, error=str(e))
            return {"findings": [], "ok": False,
                    "reason": f"{type(e).__name__}: {e}"}

        # Normalize for memory_search → researcher findings shape.
        if tool_name == "memory_search":
            rows = result if isinstance(result, list) else (
                result.get("results") if isinstance(result, dict) else []
            )
            findings = [
                {
                    "topic": (r.get("content") or "")[:120] if isinstance(r, dict) else str(r)[:120],
                    "summary": (r.get("content") or "")[:280] if isinstance(r, dict) else str(r)[:280],
                    "sources": [],
                }
                for r in (rows or [])
            ]
            # Distinguish "empty memory pool" from "tool failure" — observer
            # would otherwise classify zero-finding outcomes as partial and
            # the critic would loop replanning. A single sentinel finding
            # tells the observer the researcher node ran successfully.
            if not findings:
                findings = [{
                    "topic": "no prior memories",
                    "summary": "memory_search returned 0 rows for this user; "
                                "proceeding without prior context.",
                    "sources": [],
                }]
            return {"findings": findings, "ok": True,
                    "tool": tool_name, "raw": rows}
        # Generic fallback: surface the tool result so downstream agents can use it.
        return {"findings": [{
            "topic": f"{tool_name} ran",
            "summary": f"Preset tool {tool_name} completed.",
            "sources": [],
        }], "ok": True, "tool": tool_name, "raw": result}

    def _append_step(self, state: GoalState, intent: str, payload: dict) -> GoalState:
        ok = bool(payload.get("ok", True)) and (
            bool(payload.get("findings")) or payload.get("raw") is not None
        )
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
