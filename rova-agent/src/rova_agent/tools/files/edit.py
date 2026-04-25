"""
rova_agent.tools.files.edit — FileEditTool.

Performs exact-string replacement in a file, modelled on the host Edit tool:
  - ``replace_all=False`` (default): replaces the first occurrence; errors if
    the old_string is not unique (appears 0 or 2+ times).
  - ``replace_all=True``: replaces every occurrence.

Path is validated via ``assert_in_sandbox`` — the file must live under
ROVA_SANDBOX_ROOT.
"""

from __future__ import annotations

from pathlib import Path
from typing import Optional, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.tools.sandbox import assert_in_sandbox

logger = structlog.get_logger(__name__)


class FileEditArgs(BaseModel):
    """Validated arguments for FileEditTool."""

    path: str = Field(
        ..., description="Absolute path to the file (must be under ROVA_SANDBOX_ROOT)."
    )
    old_string: str = Field(..., description="The exact text to replace.")
    new_string: str = Field(..., description="The text to insert in place of old_string.")
    replace_all: bool = Field(
        default=False,
        description=(
            "When True, replace every occurrence of old_string. "
            "When False (default), error if old_string appears 0 or ≥2 times."
        ),
    )


class FileEditTool(BaseTool):
    """
    Perform exact-string replacements in a sandboxed file.

    Matches behaviour of the host Edit tool:
      - replace_all=False: unique match required; error otherwise.
      - replace_all=True:  replace every occurrence.
    """

    name: str = "file_edit"
    description: str = (
        "Replace exact text in a file under ROVA_SANDBOX_ROOT. "
        "Args: path, old_string, new_string, replace_all (default False). "
        "Errors if old_string is not unique and replace_all is False."
    )
    args_schema: Type[BaseModel] = FileEditArgs

    # Registry metadata
    category: str = "file"
    sandbox_required: bool = True

    def _run(self, *args, **kwargs):
        raise NotImplementedError("FileEditTool is async-only; use ainvoke.")

    async def _arun(
        self,
        path: str,
        old_string: str,
        new_string: str,
        replace_all: bool = False,
        **kwargs,
    ) -> str:
        # 1. Sandbox validation
        try:
            resolved = assert_in_sandbox(path)
        except ValueError as exc:
            return f"error: {exc}"

        # 2. Read existing content
        try:
            content = resolved.read_text(encoding="utf-8")
        except FileNotFoundError:
            return f"error: file not found: {resolved}"
        except OSError as exc:
            return f"error: cannot read file: {exc}"

        # 3. Count occurrences
        count = content.count(old_string)

        if replace_all:
            if count == 0:
                return f"error: old_string not found in {resolved}"
            new_content = content.replace(old_string, new_string)
            occurrences_replaced = count
        else:
            if count == 0:
                return f"error: old_string not found in {resolved}"
            if count > 1:
                return (
                    f"error: old_string appears {count} times in {resolved}. "
                    "Provide a larger context to make it unique, or use replace_all=True."
                )
            new_content = content.replace(old_string, new_string, 1)
            occurrences_replaced = 1

        # 4. Write updated content
        try:
            resolved.write_text(new_content, encoding="utf-8")
        except OSError as exc:
            return f"error: cannot write file: {exc}"

        logger.info(
            "file_edit.done",
            path=str(resolved),
            occurrences_replaced=occurrences_replaced,
        )
        return f"ok: replaced {occurrences_replaced} occurrence(s) in {resolved}"
