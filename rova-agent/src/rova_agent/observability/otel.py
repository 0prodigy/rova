"""
OpenTelemetry initialisation.

Span name conventions (ADR-009 / 009-trace-schema.md):
  rova.agent.<node>          — Agno agent/team run boundary
  rova.tool.<tool_name>      — individual tool call
  rova.http.<method>.<path>  — FastAPI HTTP (auto via instrumentation)
  rova.db.<operation>        — asyncpg query (auto via instrumentation)

Required span attributes on every span we create manually:
  rova.service = "agent"
  rova.user_id  (when known)
  rova.run_id   (when known)
"""

from __future__ import annotations

import os
import logging

from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource, SERVICE_NAME
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.instrumentation.asyncpg import AsyncPGInstrumentor

import structlog

logger = structlog.get_logger(__name__)

_tracer: trace.Tracer | None = None
_provider: TracerProvider | None = None


def init_otel() -> TracerProvider:
    """Init OTel; if no OTLP endpoint configured, set a local-only provider and skip export."""
    global _tracer, _provider

    if _provider is not None:
        return _provider

    from rova_agent.settings import get_settings
    settings = get_settings()

    resource = Resource.create(
        {
            SERVICE_NAME: "rova-agent",
            "rova.service": "agent",
            "deployment.environment": settings.ENV,
        }
    )

    provider = TracerProvider(resource=resource)

    if settings.otel_enabled():
        exporter = OTLPSpanExporter(
            endpoint=(settings.OTEL_EXPORTER_OTLP_ENDPOINT or "").rstrip("/") + "/v1/traces",
            headers=settings.otel_headers_dict(),
        )
        provider.add_span_processor(BatchSpanProcessor(exporter))
        logger.info("otel.initialised", endpoint=settings.OTEL_EXPORTER_OTLP_ENDPOINT)
    else:
        logger.info("otel.disabled", reason="no_otlp_endpoint")

    trace.set_tracer_provider(provider)
    _provider = provider
    _tracer = provider.get_tracer("rova-agent", schema_url="https://opentelemetry.io/schemas/1.26.0")

    # Auto-instrument frameworks (safe to run even without exporter — spans become in-memory no-ops)
    try:
        FastAPIInstrumentor().instrument()
        HTTPXClientInstrumentor().instrument()
        AsyncPGInstrumentor().instrument()
    except Exception as exc:
        logger.warning("otel.instrumentation_failed", error=str(exc))

    return provider


def get_tracer() -> trace.Tracer:
    """Return the initialised tracer. Raises if init_otel() hasn't been called."""
    if _tracer is None:
        raise RuntimeError("OTel not initialised — call init_otel() first")
    return _tracer


def get_provider() -> TracerProvider:
    """Return the initialised TracerProvider. Raises if not yet initialised."""
    if _provider is None:
        raise RuntimeError("OTel TracerProvider not initialised — call init_otel() first")
    return _provider
