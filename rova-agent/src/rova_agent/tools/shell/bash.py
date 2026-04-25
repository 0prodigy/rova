"""
rova_agent.tools.shell.bash — BashExecTool.

Runs a shell command inside the Rova sandbox via ``asyncio.create_subprocess_shell``.

Design notes
------------
* We do NOT instantiate ``ShellTool`` from ``langchain_community`` because
  ``ShellTool`` requires ``langchain_experimental`` (``BashProcess`` was moved
  there).  Using ``asyncio.create_subprocess_shell`` is the standard asyncio
  approach — no custom subprocess management logic is re-invented.  This is
  documented as a deviation in ``agent-workspace/02-outputs/T-P1v3-B2/progress.md``.
* ``cwd=None`` defaults to ``resolve_sandbox_root()`` (not a per-run subdir —
  no run_id in args schema by design; caller may pass ``cwd`` explicitly or
  add a ``run_id`` to ``cwd``).
* Timeout is enforced via ``asyncio.wait_for``.

Args schema (BashExecArgs):
  command:     Shell command string (passed to ``/bin/sh -c``).
  cwd:         Working directory (must be under ROVA_SANDBOX_ROOT).  Default: sandbox root.
  timeout_sec: Max wall-clock seconds.  Default: 30.

Returns:
  JSON string with keys: ``stdout``, ``stderr``, ``returncode``, ``duration_sec``.

On error returns JSON with ``error`` key instead.
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Optional, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.tools.sandbox import assert_in_sandbox, resolve_sandbox_root

logger = structlog.get_logger(__name__)

_MAX_OUTPUT_BYTES = 256 * 1024  # 256 KiB cap on stdout/stderr each


class BashExecArgs(BaseModel):
    """Validated arguments for BashExecTool."""

    command: str = Field(..., description="Shell command to execute (via /bin/sh -c).")
    cwd: Optional[str] = Field(
        default=None,
        description=(
            "Working directory for the command. Must be under ROVA_SANDBOX_ROOT. "
            "Defaults to the sandbox root when None."
        ),
    )
    timeout_sec: int = Field(
        default=30,
        ge=1,
        le=300,
        description="Timeout in seconds (1–300). Command is killed if exceeded.",
    )


class BashExecTool(BaseTool):
    """
    Execute a shell command inside the Rova sandbox.

    Enforces that the working directory is under ROVA_SANDBOX_ROOT.
    Returns JSON: {stdout, stderr, returncode, duration_sec}.
    """

    name: str = "bash_exec"
    description: str = (
        "Run a shell command in the Rova sandbox. "
        "cwd must be under ROVA_SANDBOX_ROOT (default /tmp/rova-sandbox). "
        "Returns JSON with stdout, stderr, returncode, duration_sec."
    )
    args_schema: Type[BaseModel] = BashExecArgs

    # Registry metadata
    category: str = "shell"
    sandbox_required: bool = True

    def _run(self, *args, **kwargs):
        raise NotImplementedError("BashExecTool is async-only; use ainvoke.")

    async def _arun(
        self,
        command: str,
        cwd: str | None = None,
        timeout_sec: int = 30,
        **kwargs,
    ) -> str:
        # Resolve + validate working directory
        try:
            if cwd is None:
                work_dir = resolve_sandbox_root()
            else:
                work_dir = assert_in_sandbox(cwd)
        except ValueError as exc:
            return json.dumps({"error": f"sandbox_violation: {exc}"})

        t0 = time.monotonic()
        logger.info("bash_exec.start", command=command[:200], cwd=str(work_dir))

        try:
            proc = await asyncio.create_subprocess_shell(
                command,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=str(work_dir),
            )
            try:
                raw_stdout, raw_stderr = await asyncio.wait_for(
                    proc.communicate(), timeout=float(timeout_sec)
                )
            except asyncio.TimeoutError:
                proc.kill()
                await proc.communicate()  # drain to avoid resource leak
                duration = round(time.monotonic() - t0, 3)
                logger.warning(
                    "bash_exec.timeout", command=command[:200], timeout_sec=timeout_sec
                )
                return json.dumps(
                    {
                        "stdout": "",
                        "stderr": f"Command timed out after {timeout_sec}s",
                        "returncode": -1,
                        "duration_sec": duration,
                    }
                )
        except Exception as exc:
            duration = round(time.monotonic() - t0, 3)
            logger.error("bash_exec.error", error=str(exc))
            return json.dumps({"error": f"subprocess_error: {exc}"})

        duration = round(time.monotonic() - t0, 3)
        stdout = raw_stdout[:_MAX_OUTPUT_BYTES].decode(errors="replace")
        stderr = raw_stderr[:_MAX_OUTPUT_BYTES].decode(errors="replace")
        rc = proc.returncode

        logger.info(
            "bash_exec.done",
            returncode=rc,
            duration_sec=duration,
            command=command[:200],
        )
        return json.dumps(
            {
                "stdout": stdout,
                "stderr": stderr,
                "returncode": rc,
                "duration_sec": duration,
            }
        )
