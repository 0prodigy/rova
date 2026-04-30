"""
Top-level LangGraph state graph for the Rova goal-completion engine (C1).

Routing
-------
  intake (HITL interrupt: wait_reason="intake")
    → planner   (sets prereq_spec; if missing required, interrupt for prereq_fix)
    → executor  (loops with observer)
       ↔ observer (marks plan-node status; on regression hands to critic)
       ↔ critic   (replans; may interrupt for replan_confirm)
       ↔ hitl_composer (interrupt for approval when card produced)
    → learner   (post-goal pass)
    → END

The top graph never invokes tools directly; only sub-agents do, via the
LangChain BaseTool list `rova_agent.tools.TOOLS` and the executor's
create_react_agent (wired in C4).

Stubs in this module (`stub_*`) are pure no-op nodes used by C1's smoke test.
Real expert agents replace them in C2–C7 by passing their `__call__` to
`build_graph(node_overrides=...)`.
"""
from __future__ import annotations

from typing import Awaitable, Callable

import structlog
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt

from rova_agent.agents.state import GoalState

logger = structlog.get_logger(__name__)

NodeFn = Callable[[GoalState], Awaitable[GoalState]]

NODE_NAMES = (
    "intake",
    "planner",
    "executor",
    "observer",
    "critic",
    "hitl_composer",
    "learner",
)


# ── Stub nodes ─────────────────────────────────────────────────────────────


async def stub_intake(state: GoalState) -> GoalState:
    if state.get("status") == "intake" and state.get("wait_reason") == "intake":
        # surface the wait to the caller; resume populates answers and clears wait_reason
        answers = interrupt({"reason": "intake", "ref": state.get("wait_ref")})
        return {**state, "wait_reason": None, "prereq_spec": answers or state["prereq_spec"], "status": "planning"}
    return {**state, "status": "planning"}


async def stub_planner(state: GoalState) -> GoalState:
    plan = state.get("plan") or [
        {"id": "n1", "agent": "executor", "intent": "stub work", "depends_on": [], "status": "pending"}
    ]
    return {**state, "plan": plan, "current_node_id": plan[0]["id"], "status": "running"}


async def stub_executor(state: GoalState) -> GoalState:
    # Mark current node done in plan; observer will confirm.
    plan = list(state.get("plan", []))
    cur = state.get("current_node_id")
    for n in plan:
        if n["id"] == cur and n.get("status") == "pending":
            n["status"] = "done"
            break
    return {**state, "plan": plan, "tick": state.get("tick", 0) + 1}


async def stub_observer(state: GoalState) -> GoalState:
    plan = state.get("plan", [])
    pending = [n for n in plan if n.get("status") == "pending"]
    if pending:
        return {**state, "current_node_id": pending[0]["id"], "status": "running"}
    return {**state, "status": "done", "current_node_id": None}


async def stub_critic(state: GoalState) -> GoalState:
    return {**state, "status": "running"}


async def stub_hitl_composer(state: GoalState) -> GoalState:
    return state


async def stub_learner(state: GoalState) -> GoalState:
    return state


DEFAULT_NODES: dict[str, NodeFn] = {
    "intake": stub_intake,
    "planner": stub_planner,
    "executor": stub_executor,
    "observer": stub_observer,
    "critic": stub_critic,
    "hitl_composer": stub_hitl_composer,
    "learner": stub_learner,
}


# ── Routing ────────────────────────────────────────────────────────────────


def _route_after_observer(state: GoalState) -> str:
    status = state.get("status")
    if status == "done":
        return "learner"
    if status == "blocked":
        return "critic"
    if status == "awaiting_human":
        return "hitl_composer"
    if state.get("tick", 0) >= state.get("tick_budget", 40):
        return "critic"
    return "executor"


def _route_after_planner(state: GoalState) -> str:
    if state.get("wait_reason") == "prereq_fix":
        return END  # caller resumes after answering
    if state.get("status") == "blocked":
        return END
    return "executor"


def _route_after_critic(state: GoalState) -> str:
    if state.get("wait_reason") == "replan_confirm":
        return END
    return "executor"


def _route_after_hitl(state: GoalState) -> str:
    if state.get("wait_reason") == "approval":
        return END
    return "executor"


# ── Builder ────────────────────────────────────────────────────────────────


def build_graph(
    *,
    node_overrides: dict[str, NodeFn] | None = None,
    checkpointer=None,
):
    """
    Build the top-level state graph.

    Args:
      node_overrides: replace any of intake|planner|executor|observer|critic|
                      hitl_composer|learner with a real expert agent's __call__.
      checkpointer:   LangGraph checkpointer; when None compiles without one
                      (used by smoke tests).
    """
    nodes = {**DEFAULT_NODES, **(node_overrides or {})}

    builder = StateGraph(GoalState)
    for name in NODE_NAMES:
        builder.add_node(name, nodes[name])

    builder.add_edge(START, "intake")
    builder.add_edge("intake", "planner")

    builder.add_conditional_edges(
        "planner", _route_after_planner, {"executor": "executor", END: END}
    )
    builder.add_edge("executor", "observer")
    builder.add_conditional_edges(
        "observer",
        _route_after_observer,
        {
            "executor": "executor",
            "critic": "critic",
            "hitl_composer": "hitl_composer",
            "learner": "learner",
        },
    )
    builder.add_conditional_edges(
        "critic", _route_after_critic, {"executor": "executor", END: END}
    )
    builder.add_conditional_edges(
        "hitl_composer", _route_after_hitl, {"executor": "executor", END: END}
    )
    builder.add_edge("learner", END)

    if checkpointer is not None:
        return builder.compile(checkpointer=checkpointer)
    return builder.compile()


def build_real_graph(*, checkpointer=None, tools=None):
    """Build the graph with real expert agents (C2–C7) wired in.

    Stubs are kept only for `intake` (HITL gate) since intake is purely a
    bookkeeping interrupt point — the planner picks up after.
    """
    from rova_agent.agents.critic import Critic
    from rova_agent.agents.executor import Executor
    from rova_agent.agents.hitl_composer import HITLComposer
    from rova_agent.agents.learner import Learner
    from rova_agent.agents.observer import Observer
    from rova_agent.agents.planner import Planner
    from rova_agent.agents.researcher import Researcher

    if tools is None:
        from rova_agent.tools import TOOLS as _TOOLS
        tools = list(_TOOLS)

    overrides = {
        "planner": Planner(),
        # Researcher is invoked when current node's agent == researcher.
        # Its run() inspects state.current_node_id; the executor stub-replacement
        # below routes per-node-agent in a single dispatcher.
        "executor": _PerNodeDispatcher(
            Researcher(tools=tools),
            Executor(tools=tools),
            HITLComposer(),
        ),
        "observer": Observer(),
        "critic": Critic(),
        "hitl_composer": HITLComposer(),
        "learner": Learner(),
    }
    return build_graph(node_overrides=overrides, checkpointer=checkpointer)


class _PerNodeDispatcher:
    """Routes the 'executor' graph node to the right expert based on
    `state.plan[current_node_id].agent`. Lets the planner emit nodes with
    agent='researcher'|'executor'|'hitl_composer' without changing the
    top-level graph topology."""

    def __init__(self, researcher, executor, hitl) -> None:
        self.researcher = researcher
        self.executor = executor
        self.hitl = hitl

    async def __call__(self, state: GoalState) -> GoalState:
        cur_id = state.get("current_node_id")
        node = next((n for n in state.get("plan", []) if n["id"] == cur_id), None)
        agent = (node or {}).get("agent", "executor")
        if agent == "researcher":
            return await self.researcher.run(state)
        if agent == "hitl_composer":
            return await self.hitl.run(state)
        # default: executor handles unknown / coder / learner-direct (rare)
        return await self.executor.run(state)


__all__ = [
    "GoalState",
    "NodeFn",
    "NODE_NAMES",
    "DEFAULT_NODES",
    "build_graph",
    "build_real_graph",
]
