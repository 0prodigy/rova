"""
system/db.py — typed DB helpers with implicit per-product schema.

Phase 1 Slice 1b: products/<slug>/skills/* used to import
`rova_agent.db.get_pool` directly and hand-code the `ext_<slug>` schema
into every SQL string. That cost grew linearly per skill. This module
fixes both: callers pass a `Product` context, the helpers interpolate
the schema via a `{schema}` placeholder, and the asyncpg pool is reused
from rova_agent (no second pool layer).

The `{schema}` placeholder is `str.format`-substituted before the SQL
goes to asyncpg. Schema names come from `Product.ext_schema` — a
controlled constant, never user input — so the format-then-execute
pattern is safe.

Usage:

    from system.db import query, execute, acquire
    from products.seo_auditor.product import PRODUCT

    rows = await query(
        PRODUCT,
        "SELECT id FROM {schema}.audits WHERE status = $1",
        "running",
    )

    audit_id = await fetchval(
        PRODUCT,
        "INSERT INTO {schema}.audits (...) VALUES (...) RETURNING id",
        ...,
    )

    # Multi-statement transactions need a connection — use acquire():
    async with acquire(PRODUCT) as conn:
        async with conn.transaction():
            await conn.execute(
                "DELETE FROM {schema}.findings WHERE audit_id=$1::uuid".format(
                    schema=PRODUCT.ext_schema
                ),
                audit_id,
            )
            ...

The pool lifecycle (create / close) still belongs to rova_agent.db —
we just re-export so callers have one import surface.
"""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any, AsyncIterator

import asyncpg

from rova_agent.db import close_pool as _close_pool
from rova_agent.db import get_pool as _get_pool
from system.product import Product

__all__ = [
    "get_pool",
    "close_pool",
    "query",
    "execute",
    "fetchval",
    "fetchrow",
    "acquire",
]


async def get_pool() -> asyncpg.Pool:
    """Return the asyncpg pool (creating on first call). Re-export of rova_agent.db.get_pool."""
    return await _get_pool()


async def close_pool() -> None:
    """Gracefully close the pool. Re-export of rova_agent.db.close_pool."""
    await _close_pool()


def _format(product: Product, sql: str) -> str:
    """Substitute the {schema} placeholder. Schema is a controlled constant."""
    return sql.format(schema=product.ext_schema)


async def query(product: Product, sql: str, *args: Any) -> list[asyncpg.Record]:
    """Run a SELECT and return all rows. SQL may use `{schema}` placeholder."""
    pool = await _get_pool()
    async with pool.acquire() as conn:
        return await conn.fetch(_format(product, sql), *args)


async def execute(product: Product, sql: str, *args: Any) -> str:
    """Run an INSERT/UPDATE/DELETE. SQL may use `{schema}` placeholder."""
    pool = await _get_pool()
    async with pool.acquire() as conn:
        return await conn.execute(_format(product, sql), *args)


async def fetchval(product: Product, sql: str, *args: Any) -> Any:
    """Run a query and return the first column of the first row. May use `{schema}` placeholder."""
    pool = await _get_pool()
    async with pool.acquire() as conn:
        return await conn.fetchval(_format(product, sql), *args)


async def fetchrow(product: Product, sql: str, *args: Any) -> asyncpg.Record | None:
    """Run a query and return the first row (or None). May use `{schema}` placeholder."""
    pool = await _get_pool()
    async with pool.acquire() as conn:
        return await conn.fetchrow(_format(product, sql), *args)


@asynccontextmanager
async def acquire(product: Product) -> AsyncIterator[asyncpg.Connection]:
    """
    Yield a raw asyncpg.Connection for multi-statement work (transactions, batched
    INSERTs). Callers format `{schema}` themselves via product.ext_schema — the
    typed wrappers above only know how to format single statements.

        async with acquire(PRODUCT) as conn:
            async with conn.transaction():
                await conn.execute(
                    "DELETE FROM {schema}.findings WHERE audit_id=$1::uuid".format(
                        schema=PRODUCT.ext_schema
                    ),
                    audit_id,
                )
    """
    pool = await _get_pool()
    async with pool.acquire() as conn:
        yield conn
