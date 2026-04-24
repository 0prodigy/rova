"""
Env-var-driven settings via pydantic-settings.
Missing required vars at boot = fast-fail with clear error.
"""

from __future__ import annotations

from functools import lru_cache
from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Supabase ───────────────────────────────────────────────────────────
    # Direct postgres:// URL for asyncpg / Agno storage (not pgbouncer)
    SUPABASE_DB_URL: str = Field(
        ...,
        description="Direct postgres:// connection string to Supabase (port 5432, not pooler)",
        examples=["postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres"],
    )
    SUPABASE_URL: str = Field(
        ...,
        description="Supabase project URL (https://<ref>.supabase.co)",
    )
    SUPABASE_SERVICE_ROLE_KEY: str = Field(
        ...,
        description="Supabase service-role key (bypasses RLS; server-side only)",
    )

    # ── Langfuse (ADR-004) — optional for local dev; client becomes a no-op if unset
    LANGFUSE_PUBLIC_KEY: str | None = Field(default=None, description="Langfuse project public key")
    LANGFUSE_SECRET_KEY: str | None = Field(default=None, description="Langfuse project secret key")
    LANGFUSE_HOST: str = Field(
        default="https://cloud.langfuse.com",
        description="Langfuse host URL",
    )

    # ── OpenTelemetry — optional for local; tracer becomes a no-op if unset
    OTEL_EXPORTER_OTLP_ENDPOINT: str | None = Field(
        default=None,
        description="OTLP HTTP endpoint (e.g. https://otlp-gateway-prod-us-central-0.grafana.net/otlp)",
    )
    OTEL_EXPORTER_OTLP_HEADERS: str | None = Field(
        default=None,
        description="Comma-separated key=value headers for OTLP auth",
    )

    # ── Inngest (ADR-002) — optional; in dev, inngest-cli uses its own dev keys
    INNGEST_SIGNING_KEY: str | None = Field(
        default=None,
        description="Inngest signing key for webhook verification (optional in dev)",
    )
    INNGEST_EVENT_KEY: str | None = Field(
        default=None,
        description="Inngest event key for sending events (optional in dev)",
    )
    INNGEST_DEV: bool = Field(default=True, description="When true, use Inngest dev mode (inngest-cli)")

    # ── LLM ───────────────────────────────────────────────────────────────
    GEMINI_API_KEY: str | None = Field(default=None, description="Google Gemini API key (primary LLM)")
    OPENAI_API_KEY: str | None = Field(default=None, description="OpenAI API key (fallback LLM)")

    # ── Zernio — global fallback when profiles.zernio_api_key is empty (local dev)
    ZERNIO_API_KEY: str | None = Field(default=None, description="Global Zernio API key fallback")
    OPENROUTER_API_KEY: str | None = Field(
        default=None,
        description="OpenRouter API key (fallback LLM routing)",
    )

    # ── Discovery tools ────────────────────────────────────────────────────
    TAVILY_API_KEY: str | None = Field(
        default=None,
        description="Tavily search API key",
    )
    FIRECRAWL_API_KEY: str | None = Field(
        default=None,
        description="Firecrawl scrape API key",
    )

    # ── Service security ───────────────────────────────────────────────────
    # Optional in dev: if unset, HMAC middleware is bypassed (see security.py).
    ROVA_AGENT_SERVICE_TOKEN: str | None = Field(
        default=None,
        description="Shared HMAC-SHA256 secret; Next.js signs all requests with this (optional in dev)",
    )

    # ── Runtime tuning ─────────────────────────────────────────────────────
    RUN_COST_CAP_USD: float = Field(
        default=1.00,
        description="Hard per-run cost cap in USD; run pauses when exceeded",
        ge=0.01,
        le=100.0,
    )
    LOG_LEVEL: str = Field(default="INFO", description="Structlog log level")
    ENV: str = Field(default="development", description="Environment name (development|staging|production)")

    @field_validator("SUPABASE_DB_URL")
    @classmethod
    def must_be_direct_postgres(cls, v: str) -> str:
        if not (v.startswith("postgres://") or v.startswith("postgresql://")):
            raise ValueError("SUPABASE_DB_URL must start with postgres:// or postgresql://")
        # Block ONLY the transaction-mode pooler (port 6543, aka pgbouncer) —
        # it breaks advisory locks used by Agno PostgresStorage.
        # The session-mode pooler on port 5432 (Supavisor) is IPv4-friendly
        # AND preserves session semantics including advisory locks, so accept it.
        if ":6543" in v:
            raise ValueError(
                "SUPABASE_DB_URL points at the transaction-mode pooler (port 6543). "
                "Use the direct URL or the session-mode pooler (port 5432). "
                "Transaction pooler breaks Agno advisory locks."
            )
        return v

    @field_validator("OTEL_EXPORTER_OTLP_HEADERS")
    @classmethod
    def headers_format(cls, v: str | None) -> str | None:
        if v is None or v == "":
            return None
        if "=" not in v:
            raise ValueError(
                "OTEL_EXPORTER_OTLP_HEADERS must be comma-separated key=value pairs, "
                "e.g. 'Authorization=Basic <token>'"
            )
        return v

    def otel_headers_dict(self) -> dict[str, str]:
        """Parse OTEL_EXPORTER_OTLP_HEADERS into a dict for the SDK. Empty if unset."""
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

    def inngest_prod_mode(self) -> bool:
        return bool(self.INNGEST_SIGNING_KEY and self.INNGEST_EVENT_KEY and not self.INNGEST_DEV)

    def is_production(self) -> bool:
        return self.ENV == "production"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return singleton settings. Fails fast if any required var is missing."""
    return Settings()
