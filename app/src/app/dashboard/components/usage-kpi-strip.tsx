"use client";

/**
 * UsageKpiStrip — compact 30-day token/cost KPI strip.
 *
 * Embeds in Settings (and anywhere else we want a quick usage view).
 * Links to the full breakdown at /dashboard/agent/usage.
 */

import Link from "next/link";
import { useAgentUsage, type UsageByCategory } from "@/hooks/useAgentUsage";
import { Loader2 } from "lucide-react";

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

function formatUsd(n: number): string {
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

const CATEGORY_LABELS: Record<string, string> = {
  llm_prompt: "LLM prompt",
  llm_completion: "LLM completion",
  tavily: "Tavily search",
  firecrawl: "Firecrawl scrape",
  // zernio_call removed (ADR-021)
  embedding: "Embeddings",
  meta_graph_call: "Meta Graph",
  scraper_call: "Scraper",
  media_generation: "Media gen",
  other: "Other",
};

function prettyCategory(cat: string): string {
  return CATEGORY_LABELS[cat] ?? cat;
}

export function UsageKpiStrip() {
  const { data, loading, error } = useAgentUsage();

  return (
    <div
      className="card"
      data-testid="usage-kpi-strip"
      style={{ padding: 20 }}
    >
      <div className="card-head" style={{ marginBottom: 12 }}>
        <span className="card-title">
          Usage &amp; <strong>costs</strong>
        </span>
        <span
          className="card-tag"
          style={{ marginLeft: "auto" }}
        >
          last 30 days
        </span>
      </div>

      {loading && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            color: "var(--text-3)",
          }}
        >
          <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
          Loading usage…
        </div>
      )}

      {error && !loading && (
        <div style={{ fontSize: 12.5, color: "var(--text-3)" }}>
          Usage data unavailable: {error}
        </div>
      )}

      {!loading && !error && data && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 12,
              marginBottom: 14,
            }}
          >
            <div
              style={{
                padding: "12px 14px",
                border: "1px solid var(--border-1)",
                borderRadius: 10,
                background: "var(--bg-2)",
              }}
              data-testid="usage-kpi-tokens"
            >
              <div
                style={{
                  fontSize: 10,
                  color: "var(--text-3)",
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                  marginBottom: 4,
                }}
              >
                Tokens
              </div>
              <div
                style={{
                  fontFamily: "var(--display)",
                  fontSize: 22,
                  color: "var(--text-0)",
                  letterSpacing: "-0.02em",
                }}
              >
                {formatTokens(data.totals.tokens)}
              </div>
            </div>
            <div
              style={{
                padding: "12px 14px",
                border: "1px solid var(--border-1)",
                borderRadius: 10,
                background: "var(--bg-2)",
              }}
              data-testid="usage-kpi-usd"
            >
              <div
                style={{
                  fontSize: 10,
                  color: "var(--text-3)",
                  textTransform: "uppercase",
                  letterSpacing: "0.1em",
                  marginBottom: 4,
                }}
              >
                Estimated cost
              </div>
              <div
                style={{
                  fontFamily: "var(--display)",
                  fontSize: 22,
                  color: "var(--text-0)",
                  letterSpacing: "-0.02em",
                }}
              >
                {formatUsd(data.totals.usd)}
              </div>
            </div>
          </div>

          {/* Per-category breakdown */}
          {data.by_category && data.by_category.length > 0 ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 12,
              }}
              data-testid="usage-kpi-categories"
            >
              {data.by_category.slice(0, 6).map((c: UsageByCategory) => (
                <div
                  key={c.category}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 999,
                    border: "1px solid var(--border-1)",
                    fontSize: 11.5,
                    color: "var(--text-2)",
                    background: "var(--bg-3)",
                    display: "flex",
                    gap: 8,
                    alignItems: "center",
                  }}
                >
                  <span style={{ color: "var(--text-0)" }}>{prettyCategory(c.category)}</span>
                  <span style={{ color: "var(--text-3)" }}>
                    {formatTokens(c.tokens)} tokens · {formatUsd(c.usd)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "var(--text-3)", marginBottom: 12 }}>
              No usage yet — activate a goal and the agent will start logging
              LLM, Tavily, and platform calls here.
            </div>
          )}

          <Link
            href="/dashboard/agent/usage"
            style={{
              fontSize: 12,
              color: "var(--teal)",
              textDecoration: "none",
            }}
          >
            View full breakdown →
          </Link>
        </>
      )}
    </div>
  );
}
