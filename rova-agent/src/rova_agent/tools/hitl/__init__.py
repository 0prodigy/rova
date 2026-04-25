"""
rova_agent.tools.hitl — B5 HITL + outcome + skill-request tools.

Tools:
    AskUserTool       (name="ask_user")      — Insert agent_questions row + emit rova/run.question_pending
    RecordOutcomeTool (name="record_outcome") — Insert agent_observations row + emit rova/run.outcome_recorded
    RequestSkillTool  (name="request_skill") — Insert skill_requests row + emit rova/skill.request (LOCKED schema)

These are BaseTool subclasses (langchain_core) registered in rova_agent.tools.TOOLS.
The legacy rova_agent.tools.questions.ask_user and rova_agent.tools.observations.record_outcome
remain untouched for backward compat (Wave F cleanup).
"""

from rova_agent.tools.hitl.ask_user import AskUserTool
from rova_agent.tools.hitl.record_outcome import RecordOutcomeTool
from rova_agent.tools.hitl.request_skill import RequestSkillTool

__all__ = [
    "AskUserTool",
    "RecordOutcomeTool",
    "RequestSkillTool",
]
