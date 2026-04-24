"""
PII scrubbing helpers — strip sensitive fields before span attributes / logs.

Only handles the fields Rova generates. Not a general-purpose scrubber.
"""

from __future__ import annotations

import re
from typing import Any

# Patterns that identify PII in string values
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[a-z]{2,}", re.IGNORECASE)
_PHONE_RE = re.compile(r"\+?[\d\s\-().]{7,20}")
_TOKEN_RE = re.compile(r"(?i)(token|key|secret|password|api_key)\s*[=:]\s*\S+")

# Attribute keys whose values must always be redacted in spans/logs
SENSITIVE_KEYS: frozenset[str] = frozenset(
    {
        "access_token",
        "refresh_token",
        "api_key",
        "platform_api_key",  # T-P0: per-user platform API key (ADR-021)
        "supabase_service_role_key",
        "password",
        "secret",
        "ROVA_AGENT_SERVICE_TOKEN",
        "SUPABASE_SERVICE_ROLE_KEY",
        "LANGFUSE_SECRET_KEY",
        "INNGEST_SIGNING_KEY",
    }
)


def scrub_value(value: str) -> str:
    """Replace recognisable PII patterns in a string with placeholders."""
    value = _EMAIL_RE.sub("[email]", value)
    value = _TOKEN_RE.sub(r"\1=[redacted]", value)
    return value


def scrub_dict(data: dict[str, Any], *, depth: int = 0) -> dict[str, Any]:
    """
    Recursively scrub a dict before logging or attaching to a span.
    Redacts sensitive keys entirely; applies scrub_value to other strings.
    """
    if depth > 5:
        return data  # avoid infinite recursion on self-referential dicts
    result: dict[str, Any] = {}
    for k, v in data.items():
        if k in SENSITIVE_KEYS:
            result[k] = "[redacted]"
        elif isinstance(v, str):
            result[k] = scrub_value(v)
        elif isinstance(v, dict):
            result[k] = scrub_dict(v, depth=depth + 1)
        elif isinstance(v, list):
            result[k] = [
                scrub_dict(item, depth=depth + 1) if isinstance(item, dict) else item
                for item in v
            ]
        else:
            result[k] = v
    return result
