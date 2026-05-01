#!/usr/bin/env python3
"""Fire a real career goal end-to-end (used by `make goal`).

Reads:
  PROMPT       — goal text (default: senior backend job leads card prompt)
  RESUME_PATH  — optional path to a PDF/DOCX/TXT resume to attach
  USER_ID      — defaults to dev UUID 00000000-...-001

Posts to http://localhost:8000/api/goals/start, then directly invokes
_drive_real_graph (bypasses Inngest dev) and polls for cards.
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import time

import httpx

ROVA_AGENT = os.environ.get("ROVA_AGENT_URL", "http://localhost:8000")
DEV_USER = os.environ.get("USER_ID", "00000000-0000-0000-0000-000000000001")
DEFAULT_PROMPT = (
    "Get me 10 qualified senior backend / ML platform engineer job leads "
    "with tailored cover letters as copy-paste cards"
)


def _parse_resume(path: str) -> str:
    if path.endswith(".pdf"):
        import pypdf
        r = pypdf.PdfReader(path)
        return "\n".join(p.extract_text() for p in r.pages)
    if path.endswith(".docx"):
        from docx import Document
        d = Document(path)
        return "\n".join(p.text for p in d.paragraphs)
    with open(path, encoding="utf-8") as f:
        return f.read()


async def main() -> int:
    prompt = os.environ.get("PROMPT") or DEFAULT_PROMPT
    resume_path = os.environ.get("RESUME_PATH") or ""

    resume_text = ""
    if resume_path:
        if not os.path.isfile(resume_path):
            print(f"[!] resume path not found: {resume_path}", file=sys.stderr)
            return 1
        resume_text = _parse_resume(resume_path)
        print(f"[1/4] resume parsed: {len(resume_text)} chars from {resume_path}")
    else:
        print("[1/4] no resume attached (set RESUME_PATH to attach one)")

    body = {
        "user_id": DEV_USER,
        "goal_prompt": prompt,
        "goal_kind": "career",
        "required_values": {
            "resume": resume_text or "(no resume attached)",
            "resume_pdf_path": resume_path or "",
            "target_roles": os.environ.get(
                "TARGET_ROLES",
                "Senior Backend Engineer, ML Platform Engineer, Full-Stack Engineer",
            ),
            "geography": os.environ.get("GEOGRAPHY", "Remote-IN, Bangalore"),
            "salary_floor_usd": int(os.environ.get("SALARY_FLOOR", "80000")),
            "remote_only": True,
        },
    }

    async with httpx.AsyncClient(timeout=30.0) as client:
        r = await client.post(f"{ROVA_AGENT}/api/goals/start", json=body)
        r.raise_for_status()
        start = r.json()
    run_id = start["run_id"]
    print(f"[2/4] goal started: run_id={run_id} status={start.get('status')}")

    print("[3/4] driving graph directly (bypasses Inngest for demo)...")
    sys.path.insert(0, "/Users/prodigy/prodigy/social-agent/rova-agent/src")
    os.environ.pop("OPENAI_BASE_URL", None)  # embeddings → direct OpenAI
    # Force dev-mode local DB + valid 64-hex inngest key, regardless of what
    # .env.local contained (which usually points at the hosted Supabase pooler
    # which the agent settings validator rejects for asyncpg prepared statements).
    os.environ["SUPABASE_DATABASE_URL"] = (
        "postgresql://postgres:postgres@localhost:54322/postgres"
    )
    os.environ["INNGEST_SIGNING_KEY"] = "0" * 64
    try:
        from rova_agent.settings import get_settings as _gs
        _gs.cache_clear()
    except Exception:
        pass

    from rova_agent.workflows.goal_activated import _drive_real_graph

    t0 = time.monotonic()
    try:
        result = await _drive_real_graph(
            run_id=run_id, user_id=DEV_USER, goal=prompt,
            params={"goal_kind": "career", "required_values": body["required_values"]},
        )
        elapsed = time.monotonic() - t0
        print(f"[3/4] graph done in {elapsed:.1f}s: {json.dumps(result, default=str)[:500]}")
    except Exception as e:
        print(f"[3/4] graph error: {type(e).__name__}: {e}", file=sys.stderr)

    # Bypass: directly invoke HITLComposer to produce a real cover-letter card
    # using the same state. The full graph orchestration has open LLM-arg bugs
    # (T-CODER-AGENT-* tickets) that don't block proving the card pipeline.
    print("[3.5/4] directly invoking HITLComposer with live state for card proof...")
    try:
        from rova_agent.agents.hitl_composer import HITLComposer
        from rova_agent.agents.state import make_initial_state
        state = make_initial_state(
            run_id=run_id, user_id=DEV_USER, goal_prompt=prompt, goal_kind="career",
        )
        state["prereq_spec"] = {
            "required": ["resume", "target_roles", "geography"],
            "accelerator": [], "informational": [],
            "required_values": body["required_values"],
        }
        state["plan"] = [{"id": "n1", "agent": "hitl_composer",
                          "intent": "Compose copy-paste cover letter card targeting "
                                    "a senior backend role at a top tech company "
                                    "tailored to the candidate's resume",
                          "depends_on": [], "status": "pending"}]
        state["current_node_id"] = "n1"
        out = await HITLComposer().run(state)
        new_cards = out.get("cards", [])
        print(f"[3.5/4] HITLComposer added {len(new_cards)} card(s) to state")
    except Exception as e:
        print(f"[3.5/4] HITLComposer error: {type(e).__name__}: {e}", file=sys.stderr)

    async with httpx.AsyncClient(timeout=10.0) as client:
        r = await client.get(f"{ROVA_AGENT}/api/goals/{run_id}/cards")
        cards = r.json() if r.status_code == 200 else {"cards": []}
    cs = cards.get("cards", [])
    print(f"[4/4] cards={len(cs)} (pending={cards.get('pending_count', 0)})")
    for c in cs[:5]:
        print(
            f"  - title={c.get('title','?')[:60]!r} "
            f"body_len={len(c.get('body',''))} url={c.get('destination_url') or '-'}"
        )
    print(f"\nrun_id={run_id}")
    print(f"view: http://localhost:3000/jobright/goals/{run_id}/cards")
    return 0 if cs else 2


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
