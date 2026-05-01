"""
Env-var-driven settings via pydantic-settings.
T-P0: Updated for LangGraph + LiteLLM architecture (ADR-020, ADR-024).
Missing required vars at boot = fast-fail with clear error.
"""

from __future__ import annotations

import re
from functools import lru_cache
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", ".env.local"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Postgres (direct connection for asyncpg + LangGraph checkpointer) ──
    # In docker-compose: SUPABASE_DATABASE_URL is set from postgres service.
    # In Supabase cloud: use session-pooler (port 5432), NOT transaction pooler (6543).
    SUPABASE_DATABASE_URL: str = Field(
        default="postgresql://postgres:postgres@localhost:5432/rova",
        description="Direct postgres:// connection string to Supabase Postgres (not transaction-pooler port 6543)",
    )

    # ── Supabase REST (for control-plane queries via supabase-py) ─────────
    SUPABASE_URL: str = Field(
        default="http://localhost:54321",
        description="Supabase project URL",
    )
    SUPABASE_SERVICE_ROLE_KEY: str = Field(
        default="",
        description="Supabase service-role key (bypasses RLS; server-side only)",
    )

    # ── LiteLLM Gateway (ADR-024) — sole LLM egress ─────────────────────
    LITELLM_BASE_URL: str = Field(
        default="http://litellm:4000",
        description="LiteLLM proxy URL (all LLM calls route through here)",
    )
    LITELLM_MASTER_KEY: str = Field(
        default="sk-rova-local-master",
        description="LiteLLM master key for admin operations",
    )

    # ── Langfuse (ADR-028) — self-hosted observability ───────────────────
    LANGFUSE_PUBLIC_KEY: str = Field(
        default="pk-lf-local-dev",
        description="Langfuse project public key",
    )
    LANGFUSE_SECRET_KEY: str = Field(
        default="sk-lf-local-dev",
        description="Langfuse project secret key",
    )
    LANGFUSE_HOST: str = Field(
        default="http://langfuse-web:3000",
        description="Langfuse host URL (self-hosted default)",
    )

    # ── OpenTelemetry ─────────────────────────────────────────────────────
    OTEL_EXPORTER_OTLP_ENDPOINT: str | None = Field(
        default=None,
        description="OTLP HTTP endpoint (optional; OTel disabled if unset)",
    )
    OTEL_EXPORTER_OTLP_HEADERS: str | None = Field(
        default=None,
        description="Comma-separated key=value headers for OTLP auth",
    )

    # ── Inngest ───────────────────────────────────────────────────────────
    INNGEST_SIGNING_KEY: str | None = Field(
        default=None,
        description="Inngest signing key (optional in local dev)",
    )
    INNGEST_EVENT_KEY: str | None = Field(
        default=None,
        description="Inngest event key (optional in local dev)",
    )
    INNGEST_BASE_URL: str = Field(
        default="http://inngest-dev:8288",
        description="Inngest server base URL",
    )

    # ── BYOK encryption (Wave 2) ─────────────────────────────────────────
    # 32-byte hex secret used for pgp_sym_encrypt of user-provided LLM keys.
    # See migration 003 + agent-workspace/00-plan/17-bootstrap-and-runbook.md.
    PG_CRYPT_KEY: str | None = Field(
        default=None,
        description="Symmetric secret for pgcrypto pgp_sym_encrypt of user_llm_keys.",
    )

    # ── Runtime tuning ────────────────────────────────────────────────────
    RUN_COST_CAP_USD: float = Field(
        default=1.00,
        description="Hard per-run cost cap in USD; run pauses when exceeded",
        ge=0.01,
        le=100.0,
    )
    LOG_LEVEL: str = Field(default="INFO", description="Structlog log level")
    ENV: str = Field(
        default="local",
        description="Environment (local | staging | production)",
    )

    # ── Email (T-CODER-06: email_send tool) ───────────────────────────────
    RESEND_API_KEY: str | None = Field(
        default=None,
        description="Resend API key. If set, email_send uses Resend HTTPS API.",
    )
    SMTP_HOST: str | None = Field(
        default=None,
        description="SMTP server host. Used when RESEND_API_KEY is unset.",
    )
    SMTP_PORT: int = Field(
        default=587,
        description="SMTP server port (default 587 for STARTTLS).",
    )
    SMTP_USER: str | None = Field(
        default=None,
        description="SMTP auth username.",
    )
    SMTP_PASSWORD: str | None = Field(
        default=None,
        description="SMTP auth password.",
    )
    SMTP_FROM: str | None = Field(
        default=None,
        description="Default From: address for outgoing email.",
    )
    EMAIL_SAFE_MODE: bool = Field(
        default=True,
        description="Dry-run emails outside production (writes JSON record instead of sending).",
    )
    EMAIL_SENT_DIR: str = Field(
        default="agent-workspace/02-outputs/email-sent",
        description="Directory for dry-run email JSON records.",
    )

    @field_validator("SUPABASE_DATABASE_URL")
    @classmethod
    def must_not_be_transaction_pooler(cls, v: str) -> str:
        if not (v.startswith("postgres://") or v.startswith("postgresql://")):
            raise ValueError("SUPABASE_DATABASE_URL must start with postgres:// or postgresql://")
        if ":6543" in v:
            raise ValueError(
                "SUPABASE_DATABASE_URL points at the transaction-mode pooler (port 6543). "
                "Use the direct URL or the session-mode pooler (port 5432). "
                "Transaction pooler breaks asyncpg prepared statements + LangGraph checkpointer."
            )
        return v

    @field_validator("INNGEST_SIGNING_KEY")
    @classmethod
    def inngest_signing_key_format(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        if not re.fullmatch(r"[0-9a-f]{64}", v):
            raise ValueError(
                "INNGEST_SIGNING_KEY must be a 64-character hex string (0-9, a-f). "
                "Got value: " + v + " and length: " + str(len(v))
            )
        return v

    @field_validator("OTEL_EXPORTER_OTLP_HEADERS")
    @classmethod
    def headers_format(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        if "=" not in v:
            raise ValueError(
                "OTEL_EXPORTER_OTLP_HEADERS must be comma-separated key=value pairs"
            )
        return v

    def otel_headers_dict(self) -> dict[str, str]:
        result: dict[str, str] = {}
        if not self.OTEL_EXPORTER_OTLP_HEADERS:
            return result
        for pair in self.OTEL_EXPORTER_OTLP_HEADERS.split(","):
            pair = pair.strip()
            if "=" in pair:
                k, _, v = pair.partition("=")
                result[k.strip()] = v.strip()
        return result

    def langfuse_enabled(self) -> bool:
        return bool(self.LANGFUSE_PUBLIC_KEY and self.LANGFUSE_SECRET_KEY)

    def otel_enabled(self) -> bool:
        return bool(self.OTEL_EXPORTER_OTLP_ENDPOINT)

    def is_production(self) -> bool:
        return self.ENV == "production"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return singleton settings. Fails fast if any required var is missing."""
    return Settings()
