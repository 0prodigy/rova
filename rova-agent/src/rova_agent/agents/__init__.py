"""
rova_agent.agents — top-level expert-agent surface (Wave C).

Wave C1 ships the GoalState typed state, BaseExpertAgent ABC, and the
top-level state graph builder with stub nodes. C2–C7 replace stubs with
real expert agents (planner, researcher, executor, observer, critic,
hitl_composer, learner). Wave D adds coder.
"""
from rova_agent.agents.base import BaseExpertAgent, LLMRole
from rova_agent.agents.graph import (
    DEFAULT_NODES,
    NODE_NAMES,
    NodeFn,
    build_graph,
    build_real_graph,
)
from rova_agent.agents.state import (
    CopyCard,
    GoalKind,
    GoalState,
    GoalStatus,
    StepRecord,
    ToolCall,
    ToolOutcome,
    WaitReason,
    make_initial_state,
)

__all__ = [
    "BaseExpertAgent",
    "LLMRole",
    "GoalState",
    "GoalKind",
    "GoalStatus",
    "WaitReason",
    "StepRecord",
    "ToolCall",
    "ToolOutcome",
    "CopyCard",
    "make_initial_state",
    "build_graph",
    "build_real_graph",
    "DEFAULT_NODES",
    "NODE_NAMES",
    "NodeFn",
]
