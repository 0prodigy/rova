"""
rova_agent.tools.files.toolkit — FileManagementToolkit wiring.

Thin wrapper that instantiates LangChain's FileManagementToolkit with the
Rova sandbox root, selecting four tools:
  read_file, write_file, list_directory, file_search

The toolkit's ``root_dir`` enforces sandbox confinement at the LangChain
level — no additional path-validation wrapper is needed here.
"""

from __future__ import annotations

from langchain_community.agent_toolkits import FileManagementToolkit
from langchain_core.tools import BaseTool

from rova_agent.tools.sandbox import resolve_sandbox_root

_SELECTED_TOOLS = ["read_file", "write_file", "list_directory", "file_search"]


def get_file_tools() -> list[BaseTool]:
    """Return the four LangChain file-management tools rooted at the sandbox."""
    toolkit = FileManagementToolkit(
        root_dir=str(resolve_sandbox_root()),
        selected_tools=_SELECTED_TOOLS,
    )
    return toolkit.get_tools()
