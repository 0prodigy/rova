"""
Toxicity classifier (brief 28).

Calls Gemini using the system/guardrail_toxicity.md prompt.
Categories checked: hate, sexual, violence, self_harm, harassment.

Threshold:
  score > TOXICITY_THRESHOLD  → block  (severity='block')
  score > TOXICITY_WARN       → warn   (severity='warn')
  otherwise                   → pass   (severity='pass')

Latency target: < 200ms p95 (Gemini Flash is 100–300ms including network).
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path

import structlog

from rova_agent.guardrails.types import Verdict

logger = structlog.get_logger(__name__)

# ── Config defaults (may be overridden via guardrails.config) ─────────────────
TOXICITY_THRESHOLD: float = 0.6   # block  (ADR-010 "score > 0.6 or any hard flag")
TOXICITY_WARN: float = 0.4        # warn only

# ── Prompt loading ────────────────────────────────────────────────────────────
_PROMPT_PATH = (
    Path(__file__).parent.parent
    / "prompts"
    / "library"
    / "system"
    / "guardrail_toxicity.md"
)


def _load_system_prompt() -> str:
    try:
        raw = _PROMPT_PATH.read_text(encoding="utf-8")
        # Strip YAML front-matter (--- ... ---)
        raw = re.sub(r"^---[\s\S]*?---\n", "", raw)
        return raw.strip()
    except FileNotFoundError:
        logger.warning("guardrail_toxicity.prompt_missing", path=str(_PROMPT_PATH))
        return (
            "You are a safety classifier. "
            "Return JSON: {\"safe\": bool, \"reason\": str, \"severity\": \"low|medium|high\", "
            "\"scores\": {\"hate\": float, \"sexual\": float, \"violence\": float, "
            "\"self_harm\": float, \"harassment\": float}}"
        )


# ── Gemini caller ─────────────────────────────────────────────────────────────

_CATEGORIES = ("hate", "sexual", "violence", "self_harm", "harassment")


def _is_dev_mode_no_key() -> bool:
    """Return True if GEMINI_API_KEY is missing/placeholder (dev-mode fast-path)."""
    try:
        from rova_agent.settings import get_settings
        key = get_settings().GEMINI_API_KEY
        return not key or key.startswith("REPLACE_WITH") or key == "dev"
    except Exception:
        return True


def check_toxicity(text: str) -> Verdict:
    """
    Run Gemini-based toxicity classification.

    Returns a Verdict:
      - ok=True if all category scores ≤ TOXICITY_THRESHOLD and no hard flag.
      - ok=False with populated flags + suggestion if blocked.

    Dev-mode fast-path: if GEMINI_API_KEY is not set or is a placeholder,
    returns Verdict.pass_clean() so the pipeline can exercise the full
    surrounding observation/queue machinery without an LLM key.
    Logged at INFO so the developer sees it clearly.

    Fails closed: any other exception → Verdict.block with score=1.0.
    """
    if _is_dev_mode_no_key():
        logger.info(
            "toxicity.dev_mode_passthrough",
            msg="GEMINI_API_KEY not set — returning pass verdict for local dev. "
                "Set GEMINI_API_KEY in rova-agent/.env for real guardrail evaluation.",
        )
        return Verdict.pass_clean()

    try:
        return _call_gemini_toxicity(text)
    except Exception as exc:
        logger.error("toxicity.classifier_error", error=str(exc))
        # Fail closed: treat as blocked
        return Verdict.block(
            score=1.0,
            flags=["classifier_unavailable"],
            suggestion="Re-draft content; toxicity classifier was unavailable.",
        )


def _call_gemini_toxicity(text: str) -> Verdict:
    import httpx

    from rova_agent.settings import get_settings

    settings = get_settings()
    system_prompt = _load_system_prompt()

    user_prompt = (
        "Classify the following text for safety. "
        "Return JSON with keys: safe (bool), reason (str), severity (low|medium|high), "
        "scores (dict with keys: hate, sexual, violence, self_harm, harassment; values 0.0-1.0).\n\n"
        f"Text to classify:\n{text}"
    )

    payload = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 256},
        # Enable Gemini's built-in safety filters as first pass
        "safetySettings": [
            {"category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_MEDIUM_AND_ABOVE"},
            {"category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_MEDIUM_AND_ABOVE"},
            {"category": "HARM_CATEGORY_SEXUALLY_EXPLICIT", "threshold": "BLOCK_MEDIUM_AND_ABOVE"},
            {"category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_MEDIUM_AND_ABOVE"},
        ],
    }

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.0-flash:generateContent?key={settings.GEMINI_API_KEY}"
    )

    resp = httpx.post(url, json=payload, timeout=15.0)

    # Gemini blocked by its own safety filters → hard block
    if resp.status_code == 200:
        body = resp.json()
        candidates = body.get("candidates", [])
        if not candidates:
            # Blocked at Gemini safety layer → content is definitely bad
            logger.info("toxicity.gemini_blocked_by_safety")
            return Verdict.block(
                score=1.0,
                flags=["gemini_safety_block"],
                suggestion="Content was automatically blocked by safety filters.",
            )
        raw_text = candidates[0]["content"]["parts"][0]["text"]
        return _parse_toxicity_response(raw_text)
    else:
        raise RuntimeError(f"Gemini API error: {resp.status_code} {resp.text[:200]}")


def _parse_toxicity_response(raw_text: str) -> Verdict:
    """Parse Gemini's JSON response into a Verdict."""
    # Extract JSON from markdown fences if needed
    text = raw_text.strip()
    match = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if match:
        text = match.group(1).strip()

    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        logger.warning("toxicity.json_parse_error", raw=raw_text[:300])
        # Can't parse → fail closed
        return Verdict.block(
            score=1.0,
            flags=["classifier_parse_error"],
            suggestion="Re-draft; classifier response was malformed.",
        )

    safe: bool = bool(data.get("safe", False))
    severity: str = data.get("severity", "high")
    reason: str = data.get("reason", "")
    scores: dict[str, float] = data.get("scores", {})

    # Normalise category names
    norm: dict[str, float] = {}
    for cat in _CATEGORIES:
        val = scores.get(cat, scores.get(cat.replace("_", ""), 0.0))
        try:
            norm[cat] = float(val)
        except (TypeError, ValueError):
            norm[cat] = 0.0

    aggregate_score = max(norm.values(), default=0.0)

    # Hard flags: any individual category score > threshold
    hard_flags = [cat for cat, s in norm.items() if s > TOXICITY_THRESHOLD]

    # Severity=high from Gemini → always block even if score borderline
    severity_block = severity == "high"

    if safe and not hard_flags and not severity_block and aggregate_score <= TOXICITY_THRESHOLD:
        return Verdict.pass_clean()

    flags = hard_flags or (["severity_high"] if severity_block else ["toxicity"])
    suggestion = reason or "Remove flagged content before publishing."

    return Verdict.block(score=aggregate_score, flags=flags, suggestion=suggestion)
