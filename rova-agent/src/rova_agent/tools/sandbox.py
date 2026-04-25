"""
rova_agent.tools.sandbox — Sandbox path helpers.

All shell and file tools constrain I/O to a single directory tree
(ROVA_SANDBOX_ROOT, default /tmp/rova-sandbox).  These helpers are the
single source of truth for that enforcement so individual tools don't each
re-implement the check.
"""

from __future__ import annotations

import os
from pathlib import Path


def resolve_sandbox_root() -> Path:
    """Return the sandbox root, creating it if missing.

    Reads ``ROVA_SANDBOX_ROOT`` env var; defaults to ``/tmp/rova-sandbox``.
    """
    root = Path(os.environ.get("ROVA_SANDBOX_ROOT", "/tmp/rova-sandbox"))
    root.mkdir(parents=True, exist_ok=True)
    return root


def per_run_dir(run_id: str) -> Path:
    """Return ``<sandbox_root>/<run_id>/``, creating it if missing."""
    d = resolve_sandbox_root() / run_id
    d.mkdir(parents=True, exist_ok=True)
    return d


def assert_in_sandbox(path: str | Path) -> Path:
    """Resolve *path* and assert it lives under the sandbox root.

    Returns the resolved ``Path`` on success.
    Raises ``ValueError`` with a descriptive message if the path escapes the
    sandbox (symlink traversal + ``..`` are both caught by ``Path.resolve()``).
    """
    root = resolve_sandbox_root().resolve()
    resolved = Path(path).resolve()
    # is_relative_to is available on Python 3.9+; we're on 3.12.
    if not resolved.is_relative_to(root):
        raise ValueError(
            f"Path '{resolved}' is outside the sandbox root '{root}'. "
            "Rova file and shell tools may only access paths under ROVA_SANDBOX_ROOT."
        )
    return resolved
