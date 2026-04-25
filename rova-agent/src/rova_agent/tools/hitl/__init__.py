"""
rova_agent.tools.hitl — B5 HITL + outcome + skill-request tools.

Tools:
    AskUserTool       (name="ask_user")      — Insert agent_questions row + emit rova/run.question_pending
    RecordOutcomeTool (name="record_outcome") — Insert agent_observations row + emit rova/run.outcome_recorded
    RequestSkillTool  (name="request_skill") — Insert skill_requests row + emit rova/skill.request (LOCKED schema)

These are the new registry-native (ToolBase subclass) versions.
The legacy rova_agent.tools.questions.ask_user and rova_agent.tools.observations.record_outcome
remain untouched for backward compat (Wave F cleanup).

Auto-registration: importing this package registers all three tools in the global registry.
"""

from rova_agent.tools.hitl.ask_user import AskUserTool
from rova_agent.tools.hitl.record_outcome import RecordOutcomeTool
from rova_agent.tools.hitl.request_skill import RequestSkillTool

__all__ = [
    "AskUserTool",
    "RecordOutcomeTool",
    "RequestSkillTool",
]

# Auto-register with the global tool registry on import
from rova_agent.tools.registry.runtime import get_registry as _get_registry

_registry = _get_registry()
for _cls in (AskUserTool, RecordOutcomeTool, RequestSkillTool):
    _registry.register_local(_cls)
