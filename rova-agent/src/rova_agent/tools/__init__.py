"""
rova_agent.tools — Static tool collection. Imported once at startup; passed to create_react_agent.

To add a new tool:
1. Implement BaseTool subclass in this package
2. Append to TOOLS list below
3. Restart agent

Self-PR loop adds tools by editing this file + the new tool module.

Legacy pre-pivot exports (search_recruiters, draft_connection_note, etc.) are preserved
below for backward compatibility. F1 ticket will remove those modules separately.
"""

from langchain_core.tools import BaseTool

from rova_agent.tools.hitl.ask_user import AskUserTool
from rova_agent.tools.hitl.record_outcome import RecordOutcomeTool
from rova_agent.tools.hitl.request_skill import RequestSkillTool
from rova_agent.tools.git.branch import GitBranchTool
from rova_agent.tools.git.commit import GitCommitTool
from rova_agent.tools.git.push import GitPushTool
from rova_agent.tools.git.pr_create import GhPrCreateTool
from rova_agent.tools.git.pr_status import GhPrStatusTool

# B2: Shell + file tools
from rova_agent.tools.shell.bash import BashExecTool
from rova_agent.tools.files.edit import FileEditTool
from rova_agent.tools.files.toolkit import get_file_tools

TOOLS: list[BaseTool] = [
    AskUserTool(),
    RecordOutcomeTool(),
    RequestSkillTool(),
    GitBranchTool(),
    GitCommitTool(),
    GitPushTool(),
    GhPrCreateTool(),
    GhPrStatusTool(),
    # B2: shell + file tools
    BashExecTool(),
    FileEditTool(),
    *get_file_tools(),
]


def get_tools(*, user_id: str | None = None, run_id: str | None = None) -> list[BaseTool]:
    """Return enabled tools, optionally filtered by per-user toggles in tool_registry table.

    For v1, returns all TOOLS unfiltered. Per-user enable/disable lookup via DB
    (tool_registry.disabled_at IS NOT NULL) is handled in routes/tools.py for the API,
    but the agent runtime always gets the full static list.
    """
    return list(TOOLS)


# ── Legacy pre-pivot exports (do NOT remove until F1 ticket runs) ─────────────
# These modules predate the pivot and will be deleted in wave F1.
# If anything in the current codebase imports these symbols, they still work.

try:
    from rova_agent.tools.search import search_recruiters, fetch_recruiter_profile
    from rova_agent.tools.drafting import (
        draft_connection_note,
        draft_dm_sequence,
        draft_content_post,
    )
    from rova_agent.tools.generate_post import generate_post
    from rova_agent.tools.queue import queue_for_approval, send_via_linkedin
    from rova_agent.tools.questions import ask_user
    from rova_agent.tools.observations import record_outcome
    from rova_agent.tools.memory import memory_read, memory_write
    from rova_agent.tools.budgets import cost_budget_check, rate_limit_check
    from rova_agent.tools.guardrails_shim import guard_output
    from rova_agent.tools.media import generate_media_asset, generate_post_visual

    _LEGACY_TOOLS = [
        search_recruiters,
        fetch_recruiter_profile,
        draft_connection_note,
        draft_dm_sequence,
        draft_content_post,
        generate_post,
        queue_for_approval,
        send_via_linkedin,
        ask_user,
        record_outcome,
        memory_read,
        memory_write,
        cost_budget_check,
        rate_limit_check,
        guard_output,
        generate_media_asset,
    ]
except ImportError:
    # F1 has already removed these modules — safe to ignore
    _LEGACY_TOOLS = []

__all__ = [
    # New BaseTool exports
    "AskUserTool",
    "RecordOutcomeTool",
    "RequestSkillTool",
    "GitBranchTool",
    "GitCommitTool",
    "GitPushTool",
    "GhPrCreateTool",
    "GhPrStatusTool",
    # B2
    "BashExecTool",
    "FileEditTool",
    "get_file_tools",
    "TOOLS",
    "get_tools",
]
