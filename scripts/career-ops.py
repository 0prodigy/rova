#!/usr/bin/env python3
"""
scripts/career-ops.py — repo-root runner for CareerOps skills.

Chains: open agent_run -> create ext_career_ops.runs -> resume_parse
-> find_jobs -> score_match -> tailor top-N -> ats_score top-N ->
close run.

Examples:
    rova-agent/.venv/bin/python scripts/career-ops.py full \\
        --resume products/career_ops/seeds/test_candidate_resume.pdf \\
        --goal "AI/Full-stack engineer in India, find 10 matches with ATS>=80" \\
        --max-jobs 10 \\
        --keywords "AI,full-stack,engineer" \\
        --top-n 3
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path


def _bootstrap_paths() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    sys.path.insert(0, str(repo_root))
    sys.path.insert(0, str(repo_root / "rova-agent" / "src"))
    # Load both .env and .env.local — Next.js side keeps NEXT_PUBLIC_*,
    # SUPABASE_SERVICE_ROLE_KEY in .env.local; rova-agent side keeps
    # SUPABASE_DATABASE_URL + LiteLLM creds in .env. Skills span both.
    for env_name in (".env", ".env.local"):
        env_path = repo_root / env_name
        if env_path.exists():
            for line in env_path.read_text().splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#") or "=" not in stripped:
                    continue
                key, _, value = stripped.partition("=")
                os.environ.setdefault(key.strip(), value.strip())


_bootstrap_paths()

from products.career_ops.product import PRODUCT  # noqa: E402
from system.db import close_pool, fetchrow, query  # noqa: E402
from system.memory import MemoryKind, record_learning, record_observation  # noqa: E402
from system.run import close_run, open_run  # noqa: E402
from system.skills import load_skill  # noqa: E402

# Phase 2 Slice 2b — multi-tenant. The legacy ROVA_DEV_USER_ID env (which
# defaulted to the burned 00000000-…-000001 UUID) is gone; callers must
# pass --user-id or set ROVA_USER_ID to a real public.profiles.id.
def _resolve_user_id(args: argparse.Namespace) -> str:
    user_id = getattr(args, "user_id", None) or os.environ.get("ROVA_USER_ID")
    if not user_id:
        raise SystemExit(
            "error: --user-id flag or ROVA_USER_ID env var is required "
            "(multi-tenant; the dev-user fallback was burned in Slice 2b). "
            "Run scripts/seed-test-user.sh to mint a real user, then export "
            "its id."
        )
    return user_id


async def _create_career_ops_run(
    *, user_id: str, goal: str, agent_run_id: str, resume_id: str | None
) -> str:
    row = await fetchrow(
        PRODUCT,
        """
        INSERT INTO {schema}.runs
          (user_id, resume_id, agent_run_id, goal_text, status)
        VALUES ($1::uuid, $2::uuid, $3::uuid, $4, 'running')
        RETURNING id
        """,
        user_id,
        resume_id,
        agent_run_id,
        goal,
    )
    return str(row["id"])


async def _close_career_ops_run(run_id: str, *, status: str) -> None:
    from system.db import execute

    await execute(
        PRODUCT,
        """
        UPDATE {schema}.runs SET status=$2, finished_at=now() WHERE id=$1::uuid
        """,
        run_id,
        status,
    )


async def cmd_full(args: argparse.Namespace) -> int:
    user_id = _resolve_user_id(args)
    keywords = [k.strip() for k in (args.keywords or "").split(",") if k.strip()]
    sources = [s.strip() for s in (args.sources or "").split(",") if s.strip()] or None

    agent_run_id = await open_run(
        product=PRODUCT,
        user_id=user_id,
        goal=args.goal,
    )
    print(f"[run] agent_run_id={agent_run_id}")
    career_ops_run_id = await _create_career_ops_run(
        user_id=user_id,
        goal=args.goal,
        agent_run_id=agent_run_id,
        resume_id=None,
    )
    print(f"[run] career_ops_run_id={career_ops_run_id}")

    try:
        # 1. resume_parse
        resume_parse = load_skill(PRODUCT, "resume-parse")
        rp = await resume_parse(
            {
                "pdf_blob_path": args.resume,
                "run_id": agent_run_id,
                "user_id": user_id,
            }
        )
        resume_id = rp["resume_id"]
        print(f"[resume_parse] resume_id={resume_id}")

        # link to run row
        from system.db import execute
        await execute(
            PRODUCT,
            """
            UPDATE {schema}.runs SET resume_id=$2::uuid WHERE id=$1::uuid
            """,
            career_ops_run_id,
            resume_id,
        )

        # 2. find_jobs
        find_jobs = load_skill(PRODUCT, "find-jobs")
        fj = await find_jobs(
            {
                "run_id": agent_run_id,
                "user_id": user_id,
                "career_ops_run_id": career_ops_run_id,
                "keywords": keywords,
                "location": args.location,
                "limit": args.max_jobs,
                "sources": sources,
                "raw_url": args.raw_url,
            }
        )
        print(f"[find_jobs] {fj}")

        # 3. score_match
        score_match = load_skill(PRODUCT, "score-match")
        sm = await score_match(
            {
                "run_id": agent_run_id,
                "user_id": user_id,
                "career_ops_run_id": career_ops_run_id,
                "resume_profile": rp["parsed"],
            }
        )
        print(f"[score_match] {sm}")

        # 4. pick top-N matches
        top_rows = await query(
            PRODUCT,
            """
            SELECT m.id AS match_id, m.score, j.title, j.company
              FROM {schema}.matches m
              JOIN {schema}.jobs j ON j.id = m.job_id
             WHERE m.run_id = $1::uuid
             ORDER BY m.score DESC
             LIMIT $2
            """,
            career_ops_run_id,
            args.top_n,
        )
        print(f"[top_matches] {len(top_rows)} selected")

        # 5+6. tailor + ats per top match
        tailor_resume = load_skill(PRODUCT, "tailor-resume")
        ats_score_skill = load_skill(PRODUCT, "ats-score")
        tailored_count = 0
        ats_count = 0
        for r in top_rows:
            match_id = str(r["match_id"])
            try:
                tr = await tailor_resume(
                    {
                        "run_id": agent_run_id,
                        "user_id": user_id,
                        "match_id": match_id,
                        "resume_profile": rp["parsed"],
                        "render_pdf": args.render_pdf,
                    }
                )
                tailored_count += 1
                print(
                    f"[tailor_resume] match={match_id} tr_id={tr['tailored_resume_id']} "
                    f"pdf={tr['pdf_blob_path']}"
                )
            except Exception as exc:  # noqa: BLE001
                print(f"[tailor_resume] match={match_id} FAILED: {exc}")
                continue
            try:
                ats = await ats_score_skill(
                    {
                        "run_id": agent_run_id,
                        "user_id": user_id,
                        "match_id": match_id,
                    }
                )
                ats_count += 1
                print(f"[ats_score] match={match_id} score={ats['ats_score']}")
            except Exception as exc:  # noqa: BLE001
                print(f"[ats_score] match={match_id} FAILED: {exc}")

        # Engine memory: ONE observation + ONE learning at run-finalize.
        # Mirrors SEO Auditor backport — proves both products use the
        # engine memory facade.
        await record_observation(
            product=PRODUCT,
            run_id=agent_run_id,
            user_id=user_id,
            node_id="career-ops.finalize",
            thought=(
                f"matches_found={sm.get('matches_count', 0)} "
                f"tailored={tailored_count} ats_count={ats_count}"
            )[:200],
            action={"goal": args.goal[:500], "max_jobs": args.max_jobs},
            outcome={
                "career_ops_run_id": career_ops_run_id,
                "matches": sm.get("matches_count", 0),
                "tailored": tailored_count,
                "ats_count": ats_count,
            },
            tick=tailored_count,
        )
        try:
            await record_learning(
                product=PRODUCT,
                user_id=user_id,
                content=(
                    f"Career run for goal {args.goal!r}: "
                    f"{sm.get('matches_count', 0)} matches; "
                    f"top-N ATS scores tailored = {tailored_count}; "
                    f"sources used = {list(fj.get('per_source', {}).keys())}"
                ),
                kind=MemoryKind.outcome,
                source_run_id=agent_run_id,
                extra_meta={"career_ops_run_id": career_ops_run_id},
            )
        except Exception as exc:  # noqa: BLE001
            print(f"[record_learning] failed (non-fatal): {exc}")

        await _close_career_ops_run(career_ops_run_id, status="done")
        await close_run(agent_run_id, status="done")

        # Final summary
        ats_rows = await query(
            PRODUCT,
            """
            SELECT a.score
              FROM {schema}.ats_scores a
              JOIN {schema}.matches m ON m.id = a.match_id
             WHERE m.run_id = $1::uuid
            """,
            career_ops_run_id,
        )
        ats_high = sum(1 for r in ats_rows if r["score"] >= 80)
        summary = {
            "career_ops_run_id": career_ops_run_id,
            "agent_run_id": agent_run_id,
            "matches_found": sm.get("matches_count", 0),
            "matches_with_ats_ge_80": ats_high,
            "tailored_count": tailored_count,
            "ats_count": ats_count,
            "jobs": fj,
        }
        print("\n=== SUMMARY ===")
        print(json.dumps(summary, indent=2))
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"[run] FAILED: {exc}")
        try:
            await _close_career_ops_run(career_ops_run_id, status="failed")
            await close_run(agent_run_id, status="failed", error=str(exc))
        except Exception:
            pass
        raise


async def _dispatch(args: argparse.Namespace) -> int:
    try:
        return await cmd_full(args)
    finally:
        await close_pool()


def main() -> int:
    parser = argparse.ArgumentParser(prog="career-ops")
    sub = parser.add_subparsers(dest="cmd", required=True)
    full = sub.add_parser("full", help="resume_parse -> find_jobs -> score_match -> tailor + ats top-N")
    full.add_argument("--resume", required=True, help="path to resume PDF (local) OR system.blobs key")
    full.add_argument("--goal", required=True)
    full.add_argument(
        "--user-id",
        default=None,
        help="public.profiles.id of the caller (multi-tenant; required). "
             "Falls back to ROVA_USER_ID env if unset.",
    )
    full.add_argument("--keywords", default="")
    full.add_argument("--location", default=None)
    full.add_argument("--sources", default=None, help="comma-sep subset; default = all")
    full.add_argument("--raw-url", default=None, help="for url_paste source")
    full.add_argument("--max-jobs", type=int, default=25)
    full.add_argument("--top-n", type=int, default=3)
    full.add_argument("--render-pdf", action="store_true", default=True)
    full.add_argument("--no-render-pdf", dest="render_pdf", action="store_false")
    args = parser.parse_args()
    return asyncio.run(_dispatch(args))


if __name__ == "__main__":
    sys.exit(main())
