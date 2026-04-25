"""
rova_agent.tools.registry.email_send — T-CODER-06 transactional email tool.

Sends a single transactional email via Resend (preferred when RESEND_API_KEY is
set) or aiosmtplib SMTP. Outside production with EMAIL_SAFE_MODE=True (default)
the tool does NOT actually send: it writes a JSON record to EMAIL_SENT_DIR and
returns provider="dry_run".

Returns (always a dict — never raises):
    {"ok": True,  "message_id": "...", "provider": "resend|smtp|dry_run"}
    {"ok": False, "error": "...",      "provider": "resend|smtp|dry_run"}

Rate limiting: deferred. Per-user > 50 emails/day cap is documented as a
follow-up — `usage_events` does not currently exist as a writable table,
so we skip the insert here rather than fabricate a schema. See ticket.
"""

from __future__ import annotations

import json
import time
import uuid
from email.message import EmailMessage
from pathlib import Path
from typing import Type

import httpx
import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, EmailStr, Field, field_validator

logger = structlog.get_logger(__name__)

_MAX_SUBJECT = 200
_MAX_BODY = 50_000


class EmailSendArgs(BaseModel):
    """Validated arguments for email_send."""

    to: EmailStr = Field(..., description="Recipient email address (validated).")
    subject: str = Field(..., description="Email subject line. ≤200 chars.")
    body_text: str = Field(..., description="Plain-text email body. ≤50000 chars.")
    body_html: str | None = Field(
        default=None,
        description="Optional HTML body (multipart alternative).",
    )
    reply_to: EmailStr | None = Field(
        default=None,
        description="Optional Reply-To address.",
    )

    @field_validator("subject")
    @classmethod
    def _subject_length(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("subject is required and must not be blank")
        if len(v) > _MAX_SUBJECT:
            raise ValueError(
                f"subject exceeds {_MAX_SUBJECT} chars (got {len(v)})"
            )
        return v

    @field_validator("body_text")
    @classmethod
    def _body_length(cls, v: str) -> str:
        if len(v) > _MAX_BODY:
            raise ValueError(
                f"body_text exceeds {_MAX_BODY} chars (got {len(v)})"
            )
        return v

    @field_validator("body_html")
    @classmethod
    def _html_length(cls, v: str | None) -> str | None:
        if v is not None and len(v) > _MAX_BODY:
            raise ValueError(
                f"body_html exceeds {_MAX_BODY} chars (got {len(v)})"
            )
        return v


class Tool(BaseTool):
    """Send a transactional email via Resend or SMTP (dry-run outside production)."""

    name: str = "email_send"
    description: str = (
        "Send a transactional email via configured Resend/SMTP provider; "
        "dry-run outside production."
    )
    args_schema: Type[BaseModel] = EmailSendArgs

    category: str = "communication"
    sandbox_required: bool = False

    def _run(self, *args, **kwargs):
        raise NotImplementedError("email_send is async-only; use ainvoke.")

    async def _arun(
        self,
        to: str,
        subject: str,
        body_text: str,
        body_html: str | None = None,
        reply_to: str | None = None,
        **kwargs,
    ) -> dict:
        from rova_agent.settings import get_settings

        settings = get_settings()
        t0 = time.monotonic()
        message_id = f"rova-{uuid.uuid4().hex}"

        # ── Dry-run path (default outside production) ─────────────────────
        if settings.EMAIL_SAFE_MODE and not settings.is_production():
            try:
                out_dir = Path(settings.EMAIL_SENT_DIR)
                out_dir.mkdir(parents=True, exist_ok=True)
                ts = int(time.time())
                payload = {
                    "message_id": message_id,
                    "to": to,
                    "from": settings.SMTP_FROM or "noreply@rova.local",
                    "reply_to": reply_to,
                    "subject": subject,
                    "body_text": body_text,
                    "body_html": body_html,
                    "ts": ts,
                }
                path = out_dir / f"{ts}-{message_id}.json"
                path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
                logger.info(
                    "email_send.dry_run",
                    message_id=message_id,
                    to=to,
                    path=str(path),
                    duration_ms=int((time.monotonic() - t0) * 1000),
                )
                return {"ok": True, "message_id": message_id, "provider": "dry_run"}
            except Exception as exc:
                logger.warning("email_send.dry_run_failed", error=str(exc))
                return {"ok": False, "error": str(exc), "provider": "dry_run"}

        # ── Resend path ───────────────────────────────────────────────────
        if settings.RESEND_API_KEY:
            try:
                from_addr = settings.SMTP_FROM or "noreply@rova.local"
                body: dict = {
                    "from": from_addr,
                    "to": [to],
                    "subject": subject,
                    "text": body_text,
                }
                if body_html:
                    body["html"] = body_html
                if reply_to:
                    body["reply_to"] = reply_to

                async with httpx.AsyncClient(timeout=30.0) as client:
                    resp = await client.post(
                        "https://api.resend.com/emails",
                        headers={
                            "Authorization": f"Bearer {settings.RESEND_API_KEY}",
                            "Content-Type": "application/json",
                        },
                        json=body,
                    )
                if resp.status_code >= 400:
                    return {
                        "ok": False,
                        "error": f"resend HTTP {resp.status_code}: {resp.text[:300]}",
                        "provider": "resend",
                    }
                data = resp.json()
                rid = data.get("id") or message_id
                logger.info(
                    "email_send.resend_ok",
                    message_id=rid,
                    to=to,
                    duration_ms=int((time.monotonic() - t0) * 1000),
                )
                return {"ok": True, "message_id": rid, "provider": "resend"}
            except Exception as exc:
                logger.warning("email_send.resend_failed", error=str(exc))
                return {"ok": False, "error": str(exc), "provider": "resend"}

        # ── SMTP path ─────────────────────────────────────────────────────
        if not settings.SMTP_HOST:
            return {
                "ok": False,
                "error": "no email provider configured (RESEND_API_KEY or SMTP_HOST required)",
                "provider": "smtp",
            }

        try:
            import aiosmtplib  # type: ignore[import-not-found]

            from_addr = settings.SMTP_FROM or settings.SMTP_USER or "noreply@rova.local"

            msg = EmailMessage()
            msg["From"] = from_addr
            msg["To"] = to
            msg["Subject"] = subject
            if reply_to:
                msg["Reply-To"] = reply_to
            msg.set_content(body_text)
            if body_html:
                msg.add_alternative(body_html, subtype="html")

            send_kwargs: dict = {
                "hostname": settings.SMTP_HOST,
                "port": settings.SMTP_PORT,
                "start_tls": True,
            }
            if settings.SMTP_USER and settings.SMTP_PASSWORD:
                send_kwargs["username"] = settings.SMTP_USER
                send_kwargs["password"] = settings.SMTP_PASSWORD

            await aiosmtplib.send(msg, **send_kwargs)

            logger.info(
                "email_send.smtp_ok",
                message_id=message_id,
                to=to,
                host=settings.SMTP_HOST,
                duration_ms=int((time.monotonic() - t0) * 1000),
            )
            return {"ok": True, "message_id": message_id, "provider": "smtp"}
        except Exception as exc:
            logger.warning("email_send.smtp_failed", error=str(exc))
            return {"ok": False, "error": str(exc), "provider": "smtp"}
