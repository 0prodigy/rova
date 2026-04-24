"use client";
import { useAgentUsage, UsageByDay } from "@/hooks/useAgentUsage";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";

function Bar({ day }: { day: UsageByDay; max: number }) {
  // max is passed as a prop but used in the parent for scale — kept for future chart use
  return null;
}

function UsageDashboard() {
  const { data, loading, error } = useAgentUsage();

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>
        Loading usage…
      </div>
    );
  }

  if (error) {
    return (
      <NoGoalEmptyState
        page="Usage"
        note={`Could not load usage data: ${error}`}
      />
    );
  }

  if (!data || (data.totals.tokens === 0 && data.by_day.length === 0)) {
    return (
      <NoGoalEmptyState
        page="Usage"
        note="Once the agent runs your first goal loop, usage stats appear here — LLM tokens, provider calls, and cost estimates."
      />
    );
  }

  const maxTokens = Math.max(...data.by_day.map((d) => d.tokens), 1);

  return (
    <div className="space-y-6">
      {/* Totals strip */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 14,
        }}
      >
        {[
          {
            label: "Total tokens · last 30d",
            value: data.totals.tokens.toLocaleString(),
          },
          {
            label: "Estimated cost · last 30d",
            value: `$${data.totals.usd.toFixed(4)}`,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            style={{
              padding: "16px 20px",
              border: "1px solid var(--border-1)",
              borderRadius: 12,
              background: "var(--bg-1)",
            }}
          >
            <div style={{ fontSize: 11, color: "var(--text-3)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: 6 }}>
              {kpi.label}
            </div>
            <div
              style={{
                fontFamily: "var(--display)",
                fontSize: 28,
                color: "var(--text-0)",
                letterSpacing: "-0.02em",
              }}
            >
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Bar chart — tokens by day */}
      <div
        style={{
          border: "1px solid var(--border-1)",
          borderRadius: 12,
          padding: 20,
          background: "var(--bg-1)",
        }}
      >
        <div
          style={{
            fontSize: 12,
            fontWeight: 500,
            color: "var(--text-1)",
            marginBottom: 16,
          }}
        >
          Tokens · last 30 days
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            gap: 4,
            height: 80,
          }}
        >
          {data.by_day.map((d) => (
            <div
              key={d.date}
              title={`${d.date} · ${d.tokens.toLocaleString()} tokens · $${d.usd.toFixed(4)}`}
              style={{
                flex: 1,
                height: `${Math.round((d.tokens / maxTokens) * 100)}%`,
                minHeight: 2,
                background: "var(--teal)",
                opacity: 0.7,
                borderRadius: "2px 2px 0 0",
                cursor: "default",
                transition: "opacity 0.1s",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
              onMouseLeave={(e) => (e.currentTarget.style.opacity = "0.7")}
            />
          ))}
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: 6,
            fontSize: 10,
            color: "var(--text-4)",
            fontFamily: "var(--mono)",
          }}
        >
          <span>{data.by_day[0]?.date ?? ""}</span>
          <span>{data.by_day[data.by_day.length - 1]?.date ?? ""}</span>
        </div>
      </div>

      {/* Per-day table */}
      <div
        style={{
          border: "1px solid var(--border-1)",
          borderRadius: 12,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr",
            gap: 12,
            padding: "8px 18px",
            background: "var(--bg-1)",
            borderBottom: "1px solid var(--border-1)",
            fontSize: 10.5,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "var(--text-3)",
            fontWeight: 500,
          }}
        >
          <div>Date</div>
          <div>Tokens</div>
          <div>Cost (USD)</div>
        </div>
        {[...data.by_day].reverse().map((d) => (
          <div
            key={d.date}
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: 12,
              padding: "10px 18px",
              borderBottom: "1px solid var(--border-1)",
              fontSize: 12,
              fontFamily: "var(--mono)",
              color: "var(--text-2)",
            }}
          >
            <div>{d.date}</div>
            <div>{d.tokens.toLocaleString()}</div>
            <div>${d.usd.toFixed(4)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function AgentUsagePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1
          className="font-display text-[28px] font-medium tracking-tight"
          style={{ color: "var(--text-0)" }}
        >
          Usage
        </h1>
        <p className="text-[13px] mt-1" style={{ color: "var(--text-3)" }}>
          Token costs, action counts, and per-category breakdowns for your agent runs.
        </p>
      </div>
      <UsageDashboard />
    </div>
  );
}
