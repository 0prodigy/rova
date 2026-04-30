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

# B3: Web search, fetch, and browse tools
from rova_agent.tools.web import get_web_tools

# B4: Memory + skill tools
from rova_agent.tools.memory import (
    MemorySearchTool,
    MemoryWriteTool,
    SkillRecallTool,
    SkillPromoteTool,
)

# Wave-D Coder-loop tools (T-CODER-01 through T-CODER-06)
from rova_agent.tools.registry.resume_parse import Tool as ResumeParseTool
from rova_agent.tools.registry.jd_parse import Tool as JdParseTool
from rova_agent.tools.registry.greenhouse_search import Tool as GreenhouseSearchTool
from rova_agent.tools.registry.lever_search import Tool as LeverSearchTool
from rova_agent.tools.registry.email_send import Tool as EmailSendTool
from rova_agent.tools.registry.profile_match import Tool as ProfileMatchTool
from rova_agent.tools.registry.linkedin_jobs_search import Tool as LinkedInJobsSearchTool
from rova_agent.tools.registry.workday_search import Tool as WorkdaySearchTool
from rova_agent.tools.registry.ats_form_fill import Tool as AtsFormFillTool

# Wave-2 fleet tools (W2-T2): creator + portal_scan.
from rova_agent.tools.registry.portals_scan import Tool as PortalsScanTool
from rova_agent.tools.registry.post_compose import Tool as PostComposeTool
from rova_agent.tools.registry.post_publish import Tool as PostPublishTool
from rova_agent.tools.registry.brand_voice_match import Tool as BrandVoiceMatchTool
from rova_agent.tools.registry.brand_voice_analyze import Tool as BrandVoiceAnalyzeTool
from rova_agent.tools.registry.swipe_match import Tool as SwipeMatchTool
from rova_agent.tools.registry.creator_schedule import Tool as CreatorScheduleTool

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
    # B3: web tools (search + fetch + 7 playwright browse tools)
    *get_web_tools(),
    # B4: memory + skill tools
    MemorySearchTool(),
    MemoryWriteTool(),
    SkillRecallTool(),
    SkillPromoteTool(),
    # Coder-loop tools (T-CODER-01..06)
    ResumeParseTool(),
    JdParseTool(),
    GreenhouseSearchTool(),
    LeverSearchTool(),
    EmailSendTool(),
    ProfileMatchTool(),
    LinkedInJobsSearchTool(),
    WorkdaySearchTool(),
    AtsFormFillTool(),
    # Wave-2 fleet (creator + portal_scan)
    PortalsScanTool(),
    PostComposeTool(),
    PostPublishTool(),
    BrandVoiceMatchTool(),
    BrandVoiceAnalyzeTool(),
    SwipeMatchTool(),
    CreatorScheduleTool(),
]


def get_tools(*, user_id: str | None = None, run_id: str | None = None) -> list[BaseTool]:
    """Return enabled tools, optionally filtered by per-user toggles in tool_registry table.

    For v1, returns all TOOLS unfiltered. Per-user enable/disable lookup via DB
    (tool_registry.disabled_at IS NOT NULL) is handled in routes/tools.py for the API,
    but the agent runtime always gets the full static list.
    """
    return list(TOOLS)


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
    # B3
    "get_web_tools",
    # B4
    "MemorySearchTool",
    "MemoryWriteTool",
    "SkillRecallTool",
    "SkillPromoteTool",
    # Coder-loop tools
    "ResumeParseTool",
    "JdParseTool",
    "GreenhouseSearchTool",
    "LeverSearchTool",
    "EmailSendTool",
    "ProfileMatchTool",
    "LinkedInJobsSearchTool",
    "WorkdaySearchTool",
    "AtsFormFillTool",
    # Wave-2 fleet
    "PortalsScanTool",
    "PostComposeTool",
    "PostPublishTool",
    "BrandVoiceMatchTool",
    "BrandVoiceAnalyzeTool",
    "SwipeMatchTool",
    "CreatorScheduleTool",
    "TOOLS",
    "get_tools",
]
