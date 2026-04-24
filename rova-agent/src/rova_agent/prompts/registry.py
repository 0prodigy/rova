"""Prompt registry — scans library/ at boot, indexes by id, exposes get/render/build_agent.

Design:
- Loads all .md files under library/ at import time (hot-reload only at boot).
- Each file has YAML frontmatter: id, description, slot, variables, version.
- `get_prompt(id)` returns rendered body (Jinja2 template with empty vars).
- `render(id, **vars)` hydrates variables and validates all declared vars are present.
- `build_agent(role, goal_slug, tools, storage)` constructs an Agno Agent with
  description + instructions populated from the registry.

Sha256 of each file body is used by seed_prompts.py to detect changes.
"""

from __future__ import annotations

import hashlib
import logging
from pathlib import Path
from typing import Any

import frontmatter  # type: ignore[import]
from jinja2 import Environment, StrictUndefined, Undefined

logger = logging.getLogger(__name__)

LIBRARY_ROOT = Path(__file__).parent / "library"

# ---------------------------------------------------------------------------
# Internal data structures
# ---------------------------------------------------------------------------


class PromptRecord:
    """Parsed prompt file."""

    def __init__(self, path: Path, meta: dict[str, Any], body: str) -> None:
        self.path = path
        self.id: str = meta["id"]
        self.version: str = str(meta.get("version", "1.0.0"))
        self.description: str = meta.get("description", "")
        self.slot: str = meta.get("slot", "instructions")
        self.variables: list[str] = meta.get("variables", [])
        self.body: str = body
        self.sha256: str = hashlib.sha256(body.encode()).hexdigest()

    def render(self, **vars: Any) -> str:
        """Render body with Jinja2. Raises ValueError if declared variable missing."""
        missing = [v for v in self.variables if v not in vars]
        if missing:
            raise ValueError(
                f"Prompt '{self.id}' missing required variables: {missing}"
            )
        env = Environment(undefined=StrictUndefined)
        return env.from_string(self.body).render(**vars)


# ---------------------------------------------------------------------------
# Registry bootstrap
# ---------------------------------------------------------------------------

_REGISTRY: dict[str, PromptRecord] = {}


def _load_library() -> None:
    """Scan LIBRARY_ROOT recursively, parse all .md files."""
    if not LIBRARY_ROOT.exists():
        logger.warning("Prompt library root not found: %s", LIBRARY_ROOT)
        return
    for path in LIBRARY_ROOT.rglob("*.md"):
        try:
            post = frontmatter.load(str(path))
            meta = dict(post.metadata)
            if "id" not in meta:
                logger.warning("Skipping %s — no 'id' in frontmatter", path)
                continue
            record = PromptRecord(path=path, meta=meta, body=post.content)
            _REGISTRY[record.id] = record
            logger.debug("Loaded prompt %s v%s", record.id, record.version)
        except Exception as exc:  # noqa: BLE001
            logger.error("Failed to load prompt file %s: %s", path, exc)


_load_library()

# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def get_prompt(prompt_id: str) -> str:
    """Return the raw body of the active prompt.

    Args:
        prompt_id: The ``id`` field from the prompt's frontmatter.

    Raises:
        KeyError: If no prompt with that id exists.
    """
    if prompt_id not in _REGISTRY:
        raise KeyError(f"Prompt '{prompt_id}' not found in registry. Available: {list(_REGISTRY)}")
    return _REGISTRY[prompt_id].body


def render(prompt_id: str, **vars: Any) -> tuple[str, str, str]:
    """Render a prompt with variables.

    Args:
        prompt_id: The prompt id.
        **vars: Variable substitutions. Must include all declared ``variables``.

    Returns:
        Tuple of (rendered_body, prompt_id, version).

    Raises:
        KeyError: Unknown prompt id.
        ValueError: Missing declared variable.
    """
    record = _REGISTRY.get(prompt_id)
    if record is None:
        raise KeyError(f"Prompt '{prompt_id}' not found in registry.")
    rendered = record.render(**vars)
    return rendered, record.id, record.version


def all_records() -> list[PromptRecord]:
    """Return all loaded PromptRecords (used by seed_prompts.py)."""
    return list(_REGISTRY.values())


def build_agent(
    role: str,
    goal_slug: str,
    tools: list[Any],
    storage: Any,
    *,
    model_id: str = "gemini-2.0-flash",
    **render_vars: Any,
) -> Any:
    """Build an Agno Agent with description + instructions from the registry.

    Args:
        role: Member role name, e.g. ``"drafter"``.
        goal_slug: Goal directory name, e.g. ``"f07_linkedin_interview"``.
        tools: List of Agno tool functions to attach.
        storage: Agno PostgresStorage instance.
        model_id: Gemini model id (default: gemini-2.0-flash).
        **render_vars: Variables to pass to render().

    Returns:
        An ``agno.agent.Agent`` instance with description and instructions set.

    Raises:
        KeyError: If the prompt id is not in the registry.
        ValueError: If required variables are missing.
        ImportError: If agno is not installed.
    """
    try:
        from agno.agent import Agent  # type: ignore[import]
        from agno.models.google import Gemini  # type: ignore[import]
    except ImportError as e:
        raise ImportError("agno must be installed: pip install agno") from e

    prompt_id = f"goals/{goal_slug}/{role}"
    record = _REGISTRY.get(prompt_id)
    if record is None:
        raise KeyError(f"Prompt '{prompt_id}' not in registry.")

    terse_record = _REGISTRY.get("system/terse_agent")
    terse_suffix = f"\n\n{terse_record.body}" if terse_record else ""

    instructions_body = record.render(**render_vars) + terse_suffix

    return Agent(
        name=f"{goal_slug}/{role}",
        description=record.description,
        model=Gemini(id=model_id),
        instructions=instructions_body,
        tools=tools,
        storage=storage,
        show_tool_calls=False,
        markdown=False,
    )
