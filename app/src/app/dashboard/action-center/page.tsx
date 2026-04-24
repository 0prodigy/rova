"use client";

/**
 * /dashboard/action-center — Action Center.
 *
 * Inbound HITL question queue (distinct from /dashboard/approvals which is
 * the outbound-action approval queue). Agents ask clarifying questions
 * mid-run; the user answers here so the run can resume.
 */

import { useMemo, useState } from "react";
import { useActionCenter } from "@/hooks/useActionCenter";
import { QuestionCard } from "./question-card";

type Filter = "pending" | "answered" | "skipped" | "expired" | "all";

const FILTER_TABS: { key: Filter; label: string; statusParam: string }[] = [
  { key: "pending", label: "Pending", statusParam: "pending" },
  { key: "answered", label: "Answered", statusParam: "answered" },
  { key: "skipped", label: "Skipped", statusParam: "skipped" },
  { key: "expired", label: "Expired", statusParam: "expired" },
  {
    key: "all",
    label: "All",
    statusParam: "pending,answered,skipped,expired,cancelled",
  },
];

export default function ActionCenterPage() {
  const [filter, setFilter] = useState<Filter>("pending");

  const statusParam =
    FILTER_TABS.find((t) => t.key === filter)?.statusParam ?? "pending";

  const { items, loading, error, answer, skip, refetch } = useActionCenter({
    status: statusParam,
    polling: filter === "pending",
    pollIntervalMs: 5000,
  });

  // Group by run_id for scan-ability
  const groupedByRun = useMemo(() => {
    const groups: Record<string, typeof items> = {};
    for (const q of items) {
      const key = q.run_id;
      if (!groups[key]) groups[key] = [];
      groups[key].push(q);
    }
    return groups;
  }, [items]);

  const runIds = Object.keys(groupedByRun);

  return (
    <div className="max-w-4xl mx-auto p-6">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1
            className="font-display font-semibold text-[28px] tracking-tight"
            style={{ color: "var(--text-0)" }}
          >
            Action Center
          </h1>
          <p
            className="mt-1 text-[13px]"
            style={{ color: "var(--text-2)" }}
          >
            Your agents ask for clarification here. Answer or skip and they
            pick up where they left off.
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="text-[12px] px-3 py-1.5 rounded-lg"
          style={{
            background: "var(--bg-2)",
            border: "1px solid var(--border-1)",
            color: "var(--text-2)",
          }}
        >
          Refresh
        </button>
      </div>

      {/* Filter tabs */}
      <div
        className="flex items-center gap-1 mb-5 p-1 rounded-lg"
        style={{
          background: "var(--bg-2)",
          border: "1px solid var(--border-1)",
          width: "fit-content",
        }}
      >
        {FILTER_TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setFilter(t.key)}
            className="px-3 py-1.5 rounded text-[12px] transition"
            style={{
              background:
                filter === t.key ? "var(--bg-3)" : "transparent",
              color:
                filter === t.key ? "var(--text-0)" : "var(--text-3)",
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div
          className="mb-4 p-3 rounded-lg text-[13px]"
          style={{
            background: "rgba(228,99,99,0.08)",
            color: "#E46363",
            border: "1px solid rgba(228,99,99,0.25)",
          }}
        >
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div
          className="text-[13px] py-10 text-center"
          style={{ color: "var(--text-3)" }}
        >
          Loading…
        </div>
      ) : items.length === 0 ? (
        <EmptyState filter={filter} />
      ) : (
        <div className="flex flex-col gap-6">
          {runIds.map((runId) => (
            <section key={runId}>
              <div
                className="mb-3 text-[11px] font-mono uppercase tracking-widest"
                style={{ color: "var(--text-3)" }}
              >
                Run {runId.slice(0, 8)} — {groupedByRun[runId].length} question
                {groupedByRun[runId].length !== 1 ? "s" : ""}
              </div>
              <div className="flex flex-col gap-3">
                {groupedByRun[runId].map((q) => (
                  <QuestionCard
                    key={q.id}
                    question={q}
                    onAnswer={answer}
                    onSkip={skip}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function EmptyState({ filter }: { filter: Filter }) {
  const messages: Record<Filter, { title: string; sub: string }> = {
    pending: {
      title: "No pending clarifications",
      sub: "Your agents have what they need. When one needs input, it shows up here.",
    },
    answered: {
      title: "No answered questions yet",
      sub: "Once you answer a clarification, it will appear here for reference.",
    },
    skipped: {
      title: "No skipped questions",
      sub: "Questions you skip (agent falls back to best guess) are listed here.",
    },
    expired: {
      title: "No expired questions",
      sub: "Questions not answered within 24h are moved here.",
    },
    all: {
      title: "No questions yet",
      sub: "When an agent asks for clarification, it will show up here.",
    },
  };
  const { title, sub } = messages[filter];
  return (
    <div
      className="glass rounded-xl p-10 text-center"
      data-testid="action-center-empty"
    >
      <div
        className="text-[15px] font-medium mb-1"
        style={{ color: "var(--text-0)" }}
      >
        {title}
      </div>
      <div className="text-[13px]" style={{ color: "var(--text-2)" }}>
        {sub}
      </div>
    </div>
  );
}
