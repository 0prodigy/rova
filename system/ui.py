"""
system/ui.py — UI Surface engine primitive.

Phase 2 Slice 2c. The agent emits dynamic UI by calling one of three
methods on a per-(user_id, goal_id) ``UISurface``:

    surface = await UISurface.get_or_create(
        user_id=...,
        goal_id=...,
        product="career-ops",
        starter=load_starter_spec(),  # or None to mint a minimal spec
    )

    await surface.replace(run_id=..., spec=full_new_spec)
    await surface.patch(run_id=..., ops=[{"op":"add", ...}, ...])  # RFC-6902
    await surface.set_data(run_id=..., data={"matches": 7, ...})

Persistence model (migration 006):

  * ``public.ui_surface`` holds the current spec + monotonic version.
    UPDATE-on-every-mutation; INSERT only on first ``get_or_create``.
  * ``public.ui_surface_event`` is the append-only log. Every replace /
    patch / set_data writes one row; the AFTER-INSERT trigger pg_notify's
    a 'rova_ui_surface' channel for Slice 2d's renderer subscriber.
  * Each mutation runs in a single asyncpg transaction so the surface
    UPDATE and the event INSERT either both land or neither does — no
    half-applied broadcast, no version skew.

Validation flow (every mutation):

  1. Build the next spec (replace = arg; patch = jsonpatch over current;
     set_data = current with ``data`` merged).
  2. Bump version: next_version = current_version + 1.
  3. Snapshot rule (architect plan §2c): if a patch would land on
     ``version % 20 == 0``, transparently upgrade it to a replace.
     Both DB row kind and event row kind are 'replace'; the caller
     still receives back the int version. Logged so we can correlate.
  4. ``component_schema.validate_spec(next_spec)`` — JSON Schema +
     integrity + caps.  Failure raises SpecValidationError before any
     write hits the DB.
  5. UPDATE ui_surface SET current_spec, current_version, updated_at;
     INSERT ui_surface_event (kind, version, payload, ...).

The class only holds the in-memory copy of the most-recent spec for
the duration of the agent run; ``get_or_create`` re-reads the row on
each call so concurrent runs (rare in v1, but possible) stay coherent.
"""

from __future__ import annotations

import json
import logging
from copy import deepcopy
from typing import Any, Literal

import asyncpg
import jsonpatch
import structlog

from system.component_schema import (
    SpecValidationError,
    validate_spec,
)
from system.db import get_pool

__all__ = [
    "UISurface",
    "SpecValidationError",  # re-export so callers have one import surface
    "SNAPSHOT_INTERVAL",
]

logger = structlog.get_logger(__name__)

# Snapshot rule (architect plan §2c). Every Nth event must be 'replace'
# so a renderer joining mid-stream can rebuild from a recent snapshot
# without replaying the full event log. Validator-enforced via the
# patch→replace transparent upgrade in `_persist_mutation`.
SNAPSHOT_INTERVAL: int = 20


EmittedBy = Literal["agent", "user", "cron"]


def _empty_spec(surface_id: str) -> dict[str, Any]:
    """Return a minimal valid spec for a brand-new surface.

    Single Empty component at root, version 1. Validates against the
    catalog schema. Used when ``get_or_create`` is called without a
    starter and no row exists yet — products that want a richer
    starter pass `starter=load_starter_spec()`.
    """
    return {
        "id": surface_id,
        "version": 1,
        "components": {
            "c-root": {
                "type": "Empty",
                "props": {
                    "title": "Surface initialising",
                    "body": "The agent will populate this dashboard shortly.",
                },
            }
        },
        "root": "c-root",
        "data": {},
    }


class UISurface:
    """Per-(user_id, goal_id) handle to a UI surface row.

    Construct via the ``get_or_create`` classmethod. Mutations
    (replace / patch / set_data) run validation + DB transaction in
    one go and return the new monotonic version int.
    """

    __slots__ = (
        "_id",
        "_user_id",
        "_goal_id",
        "_product",
        "_current_spec",
        "_current_version",
    )

    def __init__(
        self,
        *,
        id: str,
        user_id: str,
        goal_id: str,
        product: str,
        current_spec: dict[str, Any],
        current_version: int,
    ) -> None:
        self._id = id
        self._user_id = user_id
        self._goal_id = goal_id
        self._product = product
        self._current_spec = current_spec
        self._current_version = current_version

    # ── Construction ─────────────────────────────────────────────────────────

    @classmethod
    async def get_or_create(
        cls,
        *,
        user_id: str,
        goal_id: str,
        product: str,
        starter: dict[str, Any] | None = None,
    ) -> UISurface:
        """Look up the surface for (user_id, goal_id); create if absent.

        ``starter`` is the initial spec to persist on first creation
        (e.g. a product's `ui_starter.json`). When None we persist a
        minimal Empty-component spec. The starter is validated before
        insertion — products cannot ship a malformed starter past 2c.

        Raises SpecValidationError if a starter fails validation.
        """
        pool = await get_pool()
        async with pool.acquire() as conn:
            existing = await conn.fetchrow(
                """
                SELECT id, current_spec, current_version
                  FROM public.ui_surface
                 WHERE user_id = $1::uuid AND goal_id = $2::uuid
                """,
                user_id,
                goal_id,
            )
            if existing is not None:
                return cls(
                    id=str(existing["id"]),
                    user_id=user_id,
                    goal_id=goal_id,
                    product=product,
                    current_spec=_decode_jsonb(existing["current_spec"]),
                    current_version=int(existing["current_version"]),
                )

            # First-time creation — assign a UUID by INSERT...RETURNING so
            # the surface_id we use inside the spec matches the row pk.
            return await cls._create(
                conn,
                user_id=user_id,
                goal_id=goal_id,
                product=product,
                starter=starter,
            )

    @classmethod
    async def _create(
        cls,
        conn: asyncpg.Connection,
        *,
        user_id: str,
        goal_id: str,
        product: str,
        starter: dict[str, Any] | None,
    ) -> UISurface:
        # Reserve the uuid first so the spec.id matches the row pk.
        new_id = await conn.fetchval("SELECT gen_random_uuid()::text")
        if starter is None:
            spec = _empty_spec(new_id)
        else:
            spec = deepcopy(starter)
            spec["id"] = new_id
            spec["version"] = 1
        validate_spec(spec)
        async with conn.transaction():
            await conn.execute(
                """
                INSERT INTO public.ui_surface (
                    id, user_id, goal_id, product, current_spec, current_version
                ) VALUES (
                    $1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, $6
                )
                """,
                new_id,
                user_id,
                goal_id,
                product,
                json.dumps(spec),
                1,
            )
            # Initial event so the log is never empty — kind='replace'
            # because we just landed a full spec; emitted_by='agent' as
            # the run is the originator (cron/user only show up later).
            # Same RETURNING shape as the mutation path so callers
            # exercise one INSERT signature; we discard the id here
            # because there's no paired chat_message on first-create.
            await conn.fetchval(
                """
                INSERT INTO public.ui_surface_event (
                    surface_id, run_id, version, kind, payload, emitted_by
                ) VALUES (
                    $1::uuid, $2, $3, $4, $5::jsonb, $6
                ) RETURNING id
                """,
                new_id,
                None,
                1,
                "replace",
                json.dumps(spec),
                "agent",
            )
        logger.info(
            "system.ui.surface.created",
            surface_id=new_id,
            user_id=user_id,
            goal_id=goal_id,
            product=product,
        )
        return cls(
            id=new_id,
            user_id=user_id,
            goal_id=goal_id,
            product=product,
            current_spec=spec,
            current_version=1,
        )

    # ── Read accessors ───────────────────────────────────────────────────────

    @property
    def id(self) -> str:
        return self._id

    @property
    def user_id(self) -> str:
        return self._user_id

    @property
    def goal_id(self) -> str:
        return self._goal_id

    @property
    def product(self) -> str:
        return self._product

    @property
    def current_spec(self) -> dict[str, Any]:
        """Return the most-recent spec as a dict. Defensive copy."""
        return deepcopy(self._current_spec)

    @property
    def current_version(self) -> int:
        return self._current_version

    # ── Mutations ────────────────────────────────────────────────────────────

    async def replace(
        self,
        *,
        run_id: str | None,
        spec: dict[str, Any],
        emitted_by: EmittedBy = "agent",
        chat_message_kwargs: dict[str, Any] | None = None,
    ) -> int:
        """Persist a full new spec. Returns the new monotonic version int.

        ``chat_message_kwargs`` (optional, Slice 2f) — pass a dict like
        ``{"thread_id": ..., "content": ..., "run_id": ...}`` and the
        engine inserts a paired ``chat_message{role:'agent', surface_event_id=<this event id>}``
        in the SAME database transaction (architect plan §2e atomicity).
        Pre-2f callers omit the kwarg; the path is unchanged.
        """
        next_version = self._current_version + 1
        next_spec = deepcopy(spec)
        next_spec["id"] = self._id
        next_spec["version"] = next_version
        return await self._persist_mutation(
            run_id=run_id,
            kind="replace",
            payload_for_event=next_spec,
            next_spec=next_spec,
            emitted_by=emitted_by,
            chat_message_kwargs=chat_message_kwargs,
        )

    async def patch(
        self,
        *,
        run_id: str | None,
        ops: list[dict[str, Any]],
        emitted_by: EmittedBy = "agent",
        chat_message_kwargs: dict[str, Any] | None = None,
    ) -> int:
        """Apply an RFC-6902 patch. Returns the new monotonic version int.

        Snapshot rule: if the resulting version is a multiple of
        ``SNAPSHOT_INTERVAL``, the event is transparently persisted as
        kind='replace' carrying the full spec — so a renderer joining
        mid-stream can rebuild from a recent snapshot without replaying
        every patch. The caller still receives back the version int and
        does not need to special-case anything.
        """
        if not isinstance(ops, list):
            raise SpecValidationError(
                f"patch ops must be a list of RFC-6902 op dicts; got {type(ops).__name__}"
            )
        # jsonpatch raises one of {JsonPatchException, JsonPatchConflict,
        # InvalidJsonPatch} on malformed ops; the underlying jsonpointer
        # lib can also raise JsonPointerException when a path resolves
        # against a missing key. Catch all of these and surface as
        # SpecValidationError so the agent retries with a corrected patch.
        try:
            patch_obj = jsonpatch.JsonPatch(ops)
            next_spec = patch_obj.apply(self._current_spec, in_place=False)
        except (
            jsonpatch.JsonPatchException,
            jsonpatch.JsonPatchConflict,
            jsonpatch.InvalidJsonPatch,
        ) as exc:
            raise SpecValidationError(
                f"RFC-6902 patch application failed: {exc}"
            ) from exc
        except Exception as exc:  # JsonPointerException / TypeError on bad shape
            # Conservative net: any other failure during apply means the
            # caller's ops are unusable. Don't let this propagate as a
            # raw library exception — the agent contract is "tool-call
            # error -> retry with a corrected payload."
            if exc.__class__.__name__ not in {
                "JsonPointerException",
                "InvalidJsonPatch",
                "TypeError",
            }:
                raise
            raise SpecValidationError(
                f"RFC-6902 patch application failed: {exc}"
            ) from exc

        next_version = self._current_version + 1
        next_spec["id"] = self._id
        next_spec["version"] = next_version

        # Snapshot rule — transparently upgrade patch → replace at the
        # interval. Validator + persistence still see one consistent kind.
        if next_version % SNAPSHOT_INTERVAL == 0:
            logger.info(
                "system.ui.surface.snapshot_upgrade",
                surface_id=self._id,
                version=next_version,
                reason="patch landed on snapshot interval; persisted as replace",
            )
            return await self._persist_mutation(
                run_id=run_id,
                kind="replace",
                payload_for_event=next_spec,
                next_spec=next_spec,
                emitted_by=emitted_by,
                chat_message_kwargs=chat_message_kwargs,
            )

        return await self._persist_mutation(
            run_id=run_id,
            kind="patch",
            payload_for_event={"ops": ops},
            next_spec=next_spec,
            emitted_by=emitted_by,
            chat_message_kwargs=chat_message_kwargs,
        )

    async def set_data(
        self,
        *,
        run_id: str | None,
        data: dict[str, Any],
        emitted_by: EmittedBy = "agent",
        chat_message_kwargs: dict[str, Any] | None = None,
    ) -> int:
        """Replace the spec's ``data`` section. Hot path; doesn't touch components.

        ``data`` is shallow-replaced (not merged) — products that want
        merge semantics should fetch ``current_spec["data"]``, mutate
        client-side, and call ``set_data`` with the result. The hot
        path stays predictable.
        """
        next_version = self._current_version + 1
        next_spec = deepcopy(self._current_spec)
        next_spec["data"] = deepcopy(data)
        next_spec["id"] = self._id
        next_spec["version"] = next_version
        return await self._persist_mutation(
            run_id=run_id,
            kind="set_data",
            payload_for_event={"data": data},
            next_spec=next_spec,
            emitted_by=emitted_by,
            chat_message_kwargs=chat_message_kwargs,
        )

    # ── Internals ────────────────────────────────────────────────────────────

    async def _persist_mutation(
        self,
        *,
        run_id: str | None,
        kind: Literal["replace", "patch", "set_data"],
        payload_for_event: dict[str, Any],
        next_spec: dict[str, Any],
        emitted_by: EmittedBy,
        chat_message_kwargs: dict[str, Any] | None = None,
    ) -> int:
        """Validate next_spec, then UPDATE ui_surface + INSERT event in one tx.

        Slice 2e atomicity rule (architect plan §2e): when the agent
        emits a spec mutation alongside a chat reply (e.g. mid-run
        nudge response), the spec event row and the chat_message row
        must land in the SAME database transaction so a renderer never
        sees one without the other. Pass ``chat_message_kwargs`` —
        a dict like ``{"thread_id": ..., "content": ..., "run_id": ...}``
        — and we'll insert a ``chat_message{role:'agent',
        surface_event_id=<this event id>}`` inside the open tx via
        ``system.chat.post_agent_message``. ``surface_event_id`` is
        forced to the just-INSERTed event row id; callers should not
        pass it themselves.

        Slice 2f wired this kwarg through the public ``replace`` /
        ``patch`` / ``set_data`` methods so skills can emit a spec
        change + chat ack atomically (e.g. "audit complete — 12
        findings ready"). Pre-2f callers that omit the kwarg get the
        original behaviour: spec change only, no paired message.
        """
        validate_spec(next_spec)
        next_version = next_spec["version"]
        # Local import to avoid a circular reference at module-load
        # time (system.chat is small but still imports system.db,
        # same as we do — keep the seam thin).
        from system.chat import post_agent_message

        pool = await get_pool()
        async with pool.acquire() as conn, conn.transaction():
            await conn.execute(
                """
                UPDATE public.ui_surface
                   SET current_spec    = $2::jsonb,
                       current_version = $3,
                       updated_at      = now()
                 WHERE id = $1::uuid
                """,
                self._id,
                json.dumps(next_spec),
                next_version,
            )
            # RETURNING id so we can thread the new event row into a
            # paired chat_message insert in the SAME transaction.
            event_id = await conn.fetchval(
                """
                INSERT INTO public.ui_surface_event (
                    surface_id, run_id, version, kind, payload, emitted_by
                ) VALUES (
                    $1::uuid, $2, $3, $4, $5::jsonb, $6
                ) RETURNING id
                """,
                self._id,
                _maybe_uuid(run_id),
                next_version,
                kind,
                json.dumps(payload_for_event),
                emitted_by,
            )
            if chat_message_kwargs is not None:
                # Caller must not pre-set surface_event_id — we own it.
                # Drop any incoming value silently rather than raising;
                # the contract is "pass thread_id + content (and
                # optionally run_id / tool_call), we'll wire the link."
                kw = dict(chat_message_kwargs)
                kw.pop("surface_event_id", None)
                kw.pop("conn", None)
                # role defaults to 'agent' inside post_agent_message.
                await post_agent_message(
                    surface_event_id=str(event_id),
                    conn=conn,
                    **kw,
                )
        # In-memory state only flips after the tx commits successfully.
        self._current_spec = next_spec
        self._current_version = next_version
        logger.info(
            "system.ui.surface.mutated",
            surface_id=self._id,
            kind=kind,
            version=next_version,
            run_id=run_id,
            chat_paired=chat_message_kwargs is not None,
        )
        return next_version


def _decode_jsonb(value: Any) -> dict[str, Any]:
    """asyncpg returns jsonb as either a Python dict (with codec) or a str.

    Handle both shapes — older runtime configs leave jsonb as text.
    """
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        return json.loads(value)
    raise TypeError(
        f"unexpected jsonb decoding shape {type(value).__name__}; expected dict or str"
    )


def _maybe_uuid(s: str | None) -> str | None:
    """Pass-through helper. asyncpg can coerce a UUID-string for a uuid column;
    None stays None so the column accepts NULL."""
    return s


# Quiet the deprecation noise from `logging` if someone wires structlog over it.
logging.getLogger(__name__).setLevel(logging.INFO)
