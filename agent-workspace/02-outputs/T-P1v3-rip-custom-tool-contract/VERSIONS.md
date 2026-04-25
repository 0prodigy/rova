# VERSIONS.md — T-P1v3

| Package | Version | Date | Notes |
|---|---|---|---|
| langchain-core | pinned in pyproject.toml | 2026-04-25 | BaseTool is the sole tool contract |
| langgraph | pinned in pyproject.toml | 2026-04-25 | ToolNode + create_react_agent |

No new packages were added in this ticket. All existing pins from the lockfile were used.
The ticket deletes abstraction layers rather than adding dependencies.

To inspect installed versions:
```bash
cd rova-agent && uv pip show langchain-core langgraph
```
