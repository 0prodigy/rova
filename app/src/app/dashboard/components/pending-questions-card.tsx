"use client";

/**
 * Inline summary card surfacing pending Action Center questions.
 * Drop-in for the dashboard overview or a run-detail page.
 */

import Link from "next/link";
import { useActionCenter } from "@/hooks/useActionCenter";

interface Props {
  /** Scope to a specific agent run (omit for all pending for the user). */
  runId?: string;
}

export default function PendingQuestionsCard({ runId }: Props) {
  const { items, loading } = useActionCenter({
    status: "pending",
    run_id: runId,
    polling: true,
    pollIntervalMs: 10000,
  });

  if (loading && items.length === 0) return null;

  if (items.length === 0) {
    return (
      <div
        className="glass rounded-xl p-4"
        data-testid="pending-questions-card-empty"
      >
        <div
          className="text-[11px] font-mono uppercase tracking-widest mb-1"
          style={{ color: "var(--text-3)" }}
        >
          Action Center
        </div>
        <div className="text-[13px]" style={{ color: "var(--text-2)" }}>
          No pending clarifications.
        </div>
      </div>
    );
  }

  return (
    <div className="glass rounded-xl p-4" data-testid="pending-questions-card">
      <div className="flex items-center justify-between mb-3">
        <div
          className="text-[11px] font-mono uppercase tracking-widest"
          style={{ color: "var(--text-3)" }}
        >
          Action Center
        </div>
        <span
          className="text-[11px] font-mono rounded-full px-2 py-0.5"
          style={{
            background: "var(--amber-glow, rgba(247,182,83,0.15))",
            color: "var(--amber, #F7B653)",
          }}
        >
          {items.length} pending
        </span>
      </div>

      <ul className="flex flex-col gap-2 mb-3">
        {items.slice(0, 3).map((q) => (
          <li
            key={q.id}
            className="text-[13px] line-clamp-2"
            style={{ color: "var(--text-1)" }}
          >
            {q.question_text}
          </li>
        ))}
        {items.length > 3 && (
          <li
            className="text-[11px]"
            style={{ color: "var(--text-3)" }}
          >
            + {items.length - 3} more…
          </li>
        )}
      </ul>

      <Link
        href={
          runId
            ? `/dashboard/action-center?run_id=${runId}`
            : "/dashboard/action-center"
        }
        className="inline-block text-[12px] px-3 py-1.5 rounded-lg"
        style={{
          background: "var(--teal-glow, rgba(52,224,187,0.12))",
          color: "var(--teal, #34E0BB)",
          border: "1px solid rgba(52,224,187,0.25)",
        }}
      >
        Answer now →
      </Link>
    </div>
  );
}
