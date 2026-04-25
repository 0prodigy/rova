"""
BaseExpertAgent — F3 contract.

Each expert (planner, researcher, executor, observer, critic, hitl_composer,
learner, coder) subclasses this and implements `run(state) -> state`.

Sub-agents are LangGraph subgraphs internally; from the top graph's perspective
they are awaitable nodes that receive and return GoalState (or a partial dict
that the graph reducer merges).
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Literal

from rova_agent.agents.state import GoalState

LLMRole = Literal["rova-plan", "rova-exec", "rova-classify"]


class BaseExpertAgent(ABC):
    name: str = "base"
    role: LLMRole = "rova-exec"
    max_iters: int = 6

    @abstractmethod
    async def run(self, state: GoalState) -> GoalState:
        """Bounded work over state; returns new state (no in-place mutation)."""
        raise NotImplementedError

    async def __call__(self, state: GoalState) -> GoalState:
        return await self.run(state)
