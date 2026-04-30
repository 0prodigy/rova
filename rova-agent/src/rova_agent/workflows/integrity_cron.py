"""
Hourly integrity cron — generalised from career-ops merge-tracker / dedup-tracker
/ normalize-statuses / verify-pipeline / doctor scripts.

Runs every hour ('0 * * * *'). Tasks:
  1. Dedupe `application_tracker` by (user_id, job_url) keeping the
     most-recent (updated_at) row.
  2. Normalise `application_tracker.status` to the canonical enum set
     (defensive — the enum makes bad inserts fail, but free-text legacy
     rows from earlier migrations may still exist).
  3. Dedupe `scheduled_posts` by (user_id, platform, scheduled_for) when
     the table exists. Logs and continues if the table is absent (Fleet
     CREATOR ships that schema in a parallel migration).
  4. Health-check rows missing required fields → emit `operator_alerts`.
  5. Nudge follow-ups: rows with `next_action_due_at < now() - 24h` and
     status not in terminal set → emit `operator_alerts` with kind
     `integrity_followup`.

Surfaces issues into `public.operator_alerts` (migration 034). The dedup
unique index on (user_id, alert_kind, subject_table, subject_id) makes the
emit step idempotent across hourly ticks.
"""
from __future__ import annotations

from typing import Any

import inngest
import structlog

logger = structlog.get_logger(__name__)


# Canonical status values from public.application_status (migration 033).
APPLICATION_TERMINAL_STATUSES = ("rejected", "withdrawn", "offer")
APPLICATION_CANONICAL_STATUSES = (
    "saved", "applied", "interview", "offer", "rejected", "withdrawn",
)


def register_integrity_cron_functions(client: inngest.Inngest) -> list[Any]:
    @client.create_function(
        fn_id="integrity-cron",
        trigger=inngest.TriggerCron(cron="0 * * * *"),
        retries=1,
    )
    async def integrity_cron_handler(
        ctx: inngest.Context, step: inngest.Step,
    ) -> dict:
        logger.info("integrity_cron.starting")

        dedup_apps = await step.run(
            "dedup-application-tracker",
            lambda: _dedup_application_tracker(),
        )
        normalize = await step.run(
            "normalize-application-statuses",
            lambda: _normalize_application_statuses(),
        )
        dedup_posts = await step.run(
            "dedup-scheduled-posts",
            lambda: _dedup_scheduled_posts(),
        )
        missing = await step.run(
            "healthcheck-missing-fields",
            lambda: _healthcheck_missing_fields(),
        )
        followups = await step.run(
            "nudge-followups",
            lambda: _nudge_followups(),
        )

        result = {
            "dedup_applications": dedup_apps,
            "normalize_applications": normalize,
            "dedup_scheduled_posts": dedup_posts,
            "missing_fields_alerts": missing,
            "followup_alerts": followups,
        }
        logger.info("integrity_cron.complete", **result)
        return result

    return [integrity_cron_handler]


# ── Task implementations ─────────────────────────────────────────────────────


async def _get_pool():
    from rova_agent.db import create_pool
    return await create_pool()


async def _dedup_application_tracker() -> int:
    """Keep the most-recent row per (user_id, job_url); soft-merge nothing,
    delete the older duplicates outright. Returns rows deleted."""
    pool = await _get_pool()
    sql = """
        WITH ranked AS (
            SELECT id,
                   ROW_NUMBER() OVER (
                       PARTITION BY user_id, job_url
                       ORDER BY updated_at DESC, created_at DESC
                   ) AS rn
            FROM public.application_tracker
            WHERE job_url IS NOT NULL AND job_url <> ''
        )
        DELETE FROM public.application_tracker
        WHERE id IN (SELECT id FROM ranked WHERE rn > 1)
        RETURNING id
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql)
    deleted = len(rows)
    if deleted:
        logger.info("integrity_cron.dedup_applications", deleted=deleted)
    return deleted


async def _normalize_application_statuses() -> int:
    """Defensive — the enum guards inserts but legacy rows from pre-enum
    schemas may still be invalid. Casts unknowns to 'saved'.

    Returns rows touched.
    """
    pool = await _get_pool()
    canonical_csv = ",".join(f"'{s}'" for s in APPLICATION_CANONICAL_STATUSES)
    sql = f"""
        UPDATE public.application_tracker
           SET status = 'saved', updated_at = now()
         WHERE status::text NOT IN ({canonical_csv})
        RETURNING id
    """
    try:
        async with pool.acquire() as conn:
            rows = await conn.fetch(sql)
    except Exception as exc:
        # Enum-typed column rejects unknown values at SQL parse time, so this
        # query is effectively a no-op once 033 is applied. Swallow gracefully.
        logger.info("integrity_cron.normalize_skipped", error=str(exc))
        return 0
    touched = len(rows)
    if touched:
        logger.info("integrity_cron.normalize_applications", touched=touched)
    return touched


async def _dedup_scheduled_posts() -> int:
    """Dedupe scheduled_posts by (user_id, platform, scheduled_for). Returns
    rows deleted, or -1 if the table doesn't exist yet (Fleet CREATOR has not
    landed its migration)."""
    pool = await _get_pool()
    exists_sql = """
        SELECT EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = 'scheduled_posts'
        ) AS present
    """
    async with pool.acquire() as conn:
        present_row = await conn.fetchrow(exists_sql)
    if not present_row or not present_row["present"]:
        logger.info("integrity_cron.scheduled_posts_absent")
        return -1

    sql = """
        WITH ranked AS (
            SELECT id,
                   ROW_NUMBER() OVER (
                       PARTITION BY user_id, platform, scheduled_for
                       ORDER BY updated_at DESC, created_at DESC
                   ) AS rn
            FROM public.scheduled_posts
        )
        DELETE FROM public.scheduled_posts
        WHERE id IN (SELECT id FROM ranked WHERE rn > 1)
        RETURNING id
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql)
    deleted = len(rows)
    if deleted:
        logger.info("integrity_cron.dedup_scheduled_posts", deleted=deleted)
    return deleted


async def _healthcheck_missing_fields() -> int:
    """Find application_tracker rows missing job_title or company; surface
    one operator_alerts row per offender. Returns alerts emitted."""
    pool = await _get_pool()
    sql = """
        SELECT id, user_id, job_title, company
          FROM public.application_tracker
         WHERE coalesce(trim(job_title), '') = ''
            OR coalesce(trim(company),   '') = ''
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql)

    emitted = 0
    for row in rows:
        emitted += await _emit_alert(
            user_id=str(row["user_id"]),
            product="career",
            alert_kind="integrity_missing_field",
            subject_table="application_tracker",
            subject_id=str(row["id"]),
            severity="warn",
            message=(
                "Application is missing a required field "
                "(job_title or company)."
            ),
            details={
                "job_title": row["job_title"],
                "company": row["company"],
            },
        )
    if emitted:
        logger.info("integrity_cron.missing_fields_alerts", emitted=emitted)
    return emitted


async def _nudge_followups() -> int:
    """Emit operator_alerts for application rows with overdue follow-ups."""
    pool = await _get_pool()
    terminal_csv = ",".join(f"'{s}'" for s in APPLICATION_TERMINAL_STATUSES)
    sql = f"""
        SELECT id, user_id, job_title, company, status, next_action_due_at
          FROM public.application_tracker
         WHERE next_action_due_at IS NOT NULL
           AND next_action_due_at < now() - INTERVAL '24 hours'
           AND status::text NOT IN ({terminal_csv})
    """
    async with pool.acquire() as conn:
        rows = await conn.fetch(sql)

    emitted = 0
    for row in rows:
        emitted += await _emit_alert(
            user_id=str(row["user_id"]),
            product="career",
            alert_kind="integrity_followup",
            subject_table="application_tracker",
            subject_id=str(row["id"]),
            severity="info",
            message=(
                f"Follow-up overdue for {row['job_title']} @ {row['company']}."
            ),
            details={
                "status": str(row["status"]),
                "next_action_due_at": row["next_action_due_at"].isoformat()
                    if row["next_action_due_at"] else None,
            },
        )
    if emitted:
        logger.info("integrity_cron.followup_alerts", emitted=emitted)
    return emitted


async def _emit_alert(
    *,
    user_id: str,
    product: str,
    alert_kind: str,
    subject_table: str,
    subject_id: str,
    severity: str,
    message: str,
    details: dict,
) -> int:
    """Insert an operator_alerts row; ON CONFLICT DO NOTHING via the
    (user_id, alert_kind, subject_table, subject_id) unique index makes
    repeated cron ticks idempotent. Returns 1 if inserted, 0 if dedup'd."""
    import json
    pool = await _get_pool()
    sql = """
        INSERT INTO public.operator_alerts
            (user_id, product, alert_kind, severity,
             subject_table, subject_id, message, details)
        VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid, $7, $8::jsonb)
        ON CONFLICT (user_id, alert_kind, subject_table, subject_id)
            DO NOTHING
        RETURNING id
    """
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            sql,
            user_id, product, alert_kind, severity,
            subject_table, subject_id, message, json.dumps(details),
        )
    return 1 if row else 0
