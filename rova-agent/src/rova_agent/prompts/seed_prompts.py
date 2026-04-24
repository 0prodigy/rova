"""Seed prompt_versions table from library files.

Run via::

    python -m rova_agent.prompts.seed_prompts

For each .md file in library/ that has valid frontmatter:
- Hashes content (sha256).
- Upserts a row into `prompt_versions` (keyed on prompt_id + version).
- Marks the row `is_active = true`; older versions for the same id → `is_active = false`.

Idempotent: re-running does not change rows whose sha256 matches.

Migration 011 must have been applied before running this script.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

logger = logging.getLogger(__name__)
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")


SQL_UPSERT = """
INSERT INTO prompt_versions (
    prompt_name, version, content, variables, model_hint, published_by,
    is_active, notes, created_at
)
VALUES ($1, $2, $3, $4::jsonb, $5, $6, true, $7, $8)
ON CONFLICT (prompt_name, version) DO UPDATE
    SET content      = EXCLUDED.content,
        is_active    = true,
        notes        = EXCLUDED.notes,
        created_at   = EXCLUDED.created_at
WHERE prompt_versions.content <> EXCLUDED.content
    OR prompt_versions.is_active = false;
"""
# version stored as integer in schema; we parse semver major part for the int.

SQL_DEACTIVATE_OLDER = """
UPDATE prompt_versions
SET is_active = false
WHERE prompt_name = $1
  AND version <> $2;
"""


async def seed(db_url: str | None = None) -> None:
    """Upsert all library prompts into prompt_versions.

    Args:
        db_url: Postgres DSN. Falls back to SUPABASE_DB_URL env var.
    """
    try:
        import asyncpg  # type: ignore[import]
    except ImportError as e:
        raise SystemExit("asyncpg required: pip install asyncpg") from e

    url = db_url or os.environ.get("SUPABASE_DB_URL")
    if not url:
        raise SystemExit("SUPABASE_DB_URL env var not set.")

    # Import registry here so library scanned before we touch DB
    from rova_agent.prompts.registry import all_records

    records = all_records()
    if not records:
        logger.warning("No prompt records found in library — nothing to seed.")
        return

    conn: asyncpg.Connection = await asyncpg.connect(url)
    try:
        now = datetime.now(UTC)
        seeded = 0
        skipped = 0
        for rec in records:
            import json

            # Parse semver to integer version (major part only, e.g. "1.0.0" -> 1)
            try:
                version_int = int(rec.version.split(".")[0])
            except (ValueError, AttributeError):
                version_int = 1

            # model_hint: note the slot in notes field
            notes = f"slot={rec.slot}; sha256={rec.sha256}; description={rec.description}"
            variables_json = json.dumps(rec.variables)

            result = await conn.execute(
                SQL_UPSERT,
                rec.id,          # prompt_name = prompt id path
                version_int,
                rec.body,        # content
                variables_json,
                None,            # model_hint (not per-prompt; set by caller)
                "seed_prompts",  # published_by
                notes,
                now,
            )
            # Deactivate older versions for same prompt_name
            await conn.execute(SQL_DEACTIVATE_OLDER, rec.id, version_int)
            if result in ("UPDATE 0", "INSERT 0"):
                skipped += 1
                logger.debug("Skipped (no change): %s v%s", rec.id, rec.version)
            else:
                seeded += 1
                logger.info("Seeded: %s v%s", rec.id, rec.version)
        logger.info("Done — seeded %d, skipped %d (unchanged).", seeded, skipped)
    finally:
        await conn.close()


def main() -> None:
    asyncio.run(seed())


if __name__ == "__main__":
    main()
