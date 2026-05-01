"""
system/blobs.py — Supabase Storage facade for products.

Phase 1 Slice 1c: products that handle PDFs / images / arbitrary bytes
need a put/signed-url path that doesn't drag the whole `supabase-py`
client into every skill. This facade wraps `supabase.create_client(url,
service_role_key).storage.from_(bucket)` with a per-product path prefix
so upload paths can never collide across products.

Bucket convention:
  - One bucket per Rova instance: `rova-products` (created once via
    Supabase Studio or a setup script — Slice 1c does NOT create the
    bucket, since bucket creation is an admin operation, not a runtime
    concern).
  - Object key: `<product.slug>/<path>` — `path` is the caller-supplied
    relative path (e.g. "resumes/<id>.pdf").

Signed URL TTL defaults to 1 hour; product UI links re-fetch on render.

For Slice 1c the bucket name is hardcoded to `rova-products`. Slice 1d
may surface a per-product bucket if isolation matters.
"""

from __future__ import annotations

import os
from typing import Final

import structlog
from supabase import create_client

from system.product import Product

__all__ = ["put", "signed_url", "BLOB_BUCKET"]

logger = structlog.get_logger(__name__)

BLOB_BUCKET: Final[str] = "rova-products"


def _client():
    """Singleton-ish service-role client. Reads env directly to avoid coupling
    to rova_agent.settings (which products shouldn't import)."""
    url = os.environ.get("NEXT_PUBLIC_SUPABASE_URL") or os.environ.get(
        "SUPABASE_URL"
    )
    key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        raise RuntimeError(
            "system.blobs: NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY "
            "must be set for Storage uploads."
        )
    return create_client(url, key)


def _key(product: Product, path: str) -> str:
    rel = path.lstrip("/")
    return f"{product.slug}/{rel}"


def put(
    product: Product,
    path: str,
    payload: bytes,
    *,
    content_type: str = "application/octet-stream",
) -> str:
    """
    Upload bytes to Supabase Storage at `<product.slug>/<path>`. Returns
    the storage key (not the URL — call signed_url separately).

    Idempotent via upsert=true (re-uploads the same path replace the
    object).
    """
    key = _key(product, path)
    client = _client()
    client.storage.from_(BLOB_BUCKET).upload(
        key,
        payload,
        file_options={"content-type": content_type, "upsert": "true"},
    )
    logger.info(
        "system.blobs.uploaded",
        product=product.slug,
        key=key,
        bytes=len(payload),
    )
    return key


def signed_url(product: Product, path: str, ttl_seconds: int = 3600) -> str:
    """
    Mint a signed URL for an object at `<product.slug>/<path>`. Default
    TTL 1 hour. The Storage path that put() returned can be passed
    verbatim, OR a relative path (without product prefix) — both work.
    """
    if "/" in path and path.split("/", 1)[0] == product.slug:
        key = path  # already prefixed
    else:
        key = _key(product, path)
    client = _client()
    resp = client.storage.from_(BLOB_BUCKET).create_signed_url(key, ttl_seconds)
    url = resp.get("signedURL") if isinstance(resp, dict) else None
    if not url:
        raise RuntimeError(f"system.blobs: no signed URL returned for {key!r}")
    return url
