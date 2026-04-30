"""
Per-tool arg builders for deterministic plans (W2-T2).

When a plan node carries a pre-set `tool` field (the deterministic fleet
plans), the executor skips the LLM tool-picker. This module builds the args
for each known tool from state — primarily from
`state.prereq_spec.required_values` (the user's intake answers) and the
outcome of prior plan nodes (recorded in `state.history`).

If a tool isn't in this mapping the executor falls back to LLM tool-pick.
Each builder returns a partial dict; the executor merges in `run_id`/`user_id`
from state as it does today.
"""
from __future__ import annotations

from typing import Any, Callable


def _last_outcome_for_tool(history: list[dict], tool_name: str) -> dict | None:
    """Return the most recent successful outcome.value for a given tool."""
    for h in reversed(history or []):
        tc = h.get("tool_call") or {}
        if tc.get("tool") == tool_name:
            outcome = h.get("outcome") or {}
            if outcome.get("ok"):
                return outcome.get("value") or {}
    return None


def _required_values(state: dict) -> dict:
    return ((state.get("prereq_spec") or {}).get("required_values") or {})


def _args_brand_voice_analyze(state: dict) -> dict:
    rv = _required_values(state)
    samples = rv.get("voice_samples") or rv.get("samples") or []
    if isinstance(samples, str):
        samples = [s.strip() for s in samples.split("\n---\n") if s.strip()]
    if not isinstance(samples, list):
        samples = [str(samples)]
    return {
        "samples": samples or [state.get("goal_prompt", "")],
        "name": rv.get("voice_profile_name", "default"),
    }


def _args_swipe_match(state: dict) -> dict:
    rv = _required_values(state)
    query = rv.get("topic") or rv.get("source_text") or state.get("goal_prompt", "")
    return {
        "user_id": state.get("user_id", ""),
        "query": str(query)[:500],
        "k": int(rv.get("swipe_k", 5)),
    }


def _args_post_compose(state: dict) -> dict:
    rv = _required_values(state)
    history = state.get("history", [])

    # Pull voice profile from a prior brand_voice_analyze step if present;
    # otherwise from required_values directly.
    voice = rv.get("brand_voice") or {}
    prior = _last_outcome_for_tool(history, "brand_voice_analyze")
    if prior and prior.get("profile") and not voice:
        voice = prior["profile"]

    # Adapt mode: if `source_text` is in rv, prefix the topic so the LLM
    # rewrites the source for the new platform. post_compose has no formal
    # `adapt` mode — we use the topic field to carry the intent.
    topic = rv.get("topic")
    source_text = rv.get("source_text")
    target_platform = rv.get("target_platform")
    if source_text and not topic:
        platform_hint = target_platform or rv.get("platform") or "linkedin"
        topic = (
            f"Adapt the following post for {platform_hint}, keeping the core idea "
            f"but rewriting tone and length for that platform's conventions:\n\n{source_text}"
        )

    platforms = rv.get("platforms")
    if not platforms:
        single = target_platform or rv.get("platform")
        platforms = [single] if single else ["linkedin"]
    if isinstance(platforms, str):
        platforms = [platforms]

    return {
        "topic": str(topic or state.get("goal_prompt", ""))[:2000],
        "platforms": platforms,
        "brand_voice": voice if isinstance(voice, dict) else {},
        "cta": rv.get("cta"),
    }


def _args_brand_voice_match(state: dict) -> dict:
    rv = _required_values(state)
    history = state.get("history", [])
    voice = rv.get("brand_voice") or {}
    prior_voice = _last_outcome_for_tool(history, "brand_voice_analyze")
    if prior_voice and prior_voice.get("profile") and not voice:
        voice = prior_voice["profile"]

    # Find the just-composed draft body
    compose = _last_outcome_for_tool(history, "post_compose") or {}
    drafts = compose.get("drafts") or {}
    draft_body = ""
    if isinstance(drafts, dict) and drafts:
        first = next(iter(drafts.values()))
        if isinstance(first, dict):
            draft_body = first.get("body") or ""
    if not draft_body:
        draft_body = rv.get("body") or rv.get("source_text") or ""

    return {
        "draft": draft_body,
        "brand_voice": voice if isinstance(voice, dict) else {},
    }


def _args_creator_schedule(state: dict) -> dict:
    rv = _required_values(state)
    return {
        "user_id": state.get("user_id", ""),
        "platform": rv.get("platform") or "linkedin",
        "body": rv.get("body") or "",
        "scheduled_for": rv.get("scheduled_for") or "",
        "hashtags": rv.get("hashtags") or [],
        "voice_profile_id": rv.get("voice_profile_id"),
        "source_run_id": state.get("run_id"),
    }


def _args_post_publish(state: dict) -> dict:
    rv = _required_values(state)
    history = state.get("history", [])
    # If a creator_schedule outcome exists, prefer its copy_payload.
    sched = _last_outcome_for_tool(history, "creator_schedule") or {}
    cp = sched.get("copy_payload") or {}
    return {
        "platform": cp.get("platform") or rv.get("platform") or "linkedin",
        "body": cp.get("body") or rv.get("body") or "",
        "hashtags": cp.get("hashtags") or rv.get("hashtags") or [],
        "mode": "copy",
    }


def _args_portals_scan(state: dict) -> dict:
    rv = _required_values(state)
    return {
        "archetype": rv.get("archetype"),
        "query": rv.get("target_roles") or rv.get("query"),
        "location": rv.get("geography") or rv.get("location"),
        "per_company_limit": int(rv.get("per_company_limit", 25)),
        "max_concurrency": int(rv.get("max_concurrency", 4)),
    }


def _args_profile_match(state: dict) -> dict:
    """Score scanned jobs against the user resume.

    profile_match's exact arg shape varies; we pass user_id + scan results
    keyed under `jobs` for the tool to consume. The tool is registered in
    `tools/__init__.py` and accepts run_id/user_id injection from the executor.
    """
    rv = _required_values(state)
    history = state.get("history", [])
    scan = _last_outcome_for_tool(history, "portals_scan") or {}
    return {
        "user_id": state.get("user_id", ""),
        "resume_id": rv.get("resume_id"),
        "scan_results": scan.get("results") or [],
    }


def _args_memory_search(state: dict) -> dict:
    rv = _required_values(state)
    query = (
        rv.get("topic")
        or rv.get("source_text")
        or rv.get("target_roles")
        or state.get("goal_prompt", "")
    )
    return {
        "user_id": state.get("user_id", ""),
        "query": str(query)[:500],
        "k": 5,
    }


# Registry of tool name → arg builder. Executor consults this when a plan
# node carries a `tool` field. Falls back to LLM pick if not listed.
ARG_BUILDERS: dict[str, Callable[[dict], dict]] = {
    "brand_voice_analyze": _args_brand_voice_analyze,
    "swipe_match": _args_swipe_match,
    "post_compose": _args_post_compose,
    "brand_voice_match": _args_brand_voice_match,
    "creator_schedule": _args_creator_schedule,
    "post_publish": _args_post_publish,
    "portals_scan": _args_portals_scan,
    # profile_match deliberately NOT registered: the deterministic portal_scan
    # plan no longer scores inline (schema mismatched the tool's pydantic
    # spec). Real scoring lives in the W2-T3 background workflow. Function
    # kept for a possible future revisit.
    "memory_search": _args_memory_search,
}


def build_args(tool_name: str, state: dict) -> dict[str, Any] | None:
    """Return a partial arg dict for the tool, or None if unsupported."""
    builder = ARG_BUILDERS.get(tool_name)
    if builder is None:
        return None
    try:
        return builder(state) or {}
    except Exception:
        # Don't crash the executor — fall back to LLM tool-pick.
        return None


__all__ = ["ARG_BUILDERS", "build_args"]
