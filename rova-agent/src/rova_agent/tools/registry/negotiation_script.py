"""
rova_agent.tools.registry.negotiation_script — salary negotiation script tool.

Generates a structured negotiation script via LiteLLM. Mirrors the prompt
used by the Next.js /api/jobright/negotiation route so agent-side and
UI-side scripts stay consistent. Frame ports career-ops MIT framework:

  1. Opening
  2. Anchor
  3. Trade-room
  4. Walk-away
  5. Close

Returns:
    {"ok": True,  "script": "<markdown>"}
    {"ok": False, "error": "<reason>"}
"""

from __future__ import annotations

from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.llm import llm_chat

logger = structlog.get_logger(__name__)

_SYSTEM_PROMPT = (
    "You are a senior compensation negotiation coach. Output a CONCISE "
    "negotiation script the candidate can read aloud or paste into email. "
    "Use this 5-act frame: 1) Opening — gratitude + enthusiasm, anchor on a "
    "specific package number; 2) Anchor — name a specific counter (TC + base "
    "+ equity + sign-on); 3) Trade-room — concessions you'd accept (start "
    "date, role scope) for higher comp; 4) Walk-away — the line you won't "
    "cross + alternatives if not met; 5) Close — affirmative ask + concrete "
    "next step + tight timeline. Keep total under 250 words. Plain markdown. "
    "No corporate fluff."
)


class NegotiationArgs(BaseModel):
    """Validated arguments for negotiation_script."""

    role: str = Field(..., description="Target role title.")
    location: str | None = Field(default=None, description="Geo + remote/hybrid mode.")
    comp_offer: float | None = Field(
        default=None,
        description="Current TC offer in USD (if any).",
    )
    leverage: str | None = Field(
        default=None,
        description="Free-form leverage description (competing offers, FAANG band, etc.).",
    )
    user_id: str = Field(..., description="Owning user UUID for LiteLLM headers.")
    run_id: str | None = Field(default=None, description="Agent run UUID for tracing.")


class Tool(BaseTool):
    """Generate a structured salary-negotiation script via LiteLLM."""

    name: str = "negotiation_script"
    description: str = (
        "Generate a 5-act salary negotiation script for the user given role, "
        "location, comp offer, and leverage."
    )
    args_schema: Type[BaseModel] = NegotiationArgs

    category: str = "career"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError(
            "negotiation_script is async-only; call via ainvoke()."
        )

    async def _arun(
        self,
        role: str,
        user_id: str,
        location: str | None = None,
        comp_offer: float | None = None,
        leverage: str | None = None,
        run_id: str | None = None,
        **kwargs: Any,
    ) -> dict:
        ctx_lines = [
            f"Role: {role}",
            f"Location: {location or 'unspecified'}",
        ]
        if comp_offer is not None:
            ctx_lines.append(f"Current offer (TC USD): {comp_offer}")
        if leverage:
            ctx_lines.append(f"Candidate leverage: {leverage}")

        try:
            script = await llm_chat(
                messages=[
                    {"role": "system", "content": _SYSTEM_PROMPT},
                    {"role": "user", "content": "\n".join(ctx_lines)},
                ],
                role="rova-exec",
                user_id=user_id,
                run_id=run_id or "negotiation_script",
                max_tokens=700,
                temperature=0.4,
            )
        except Exception as exc:
            logger.warning("negotiation_script.llm_failed", error=str(exc))
            return {"ok": False, "error": f"llm_error:{type(exc).__name__}"}

        return {"ok": True, "script": script}


__all__ = ["Tool", "NegotiationArgs"]
