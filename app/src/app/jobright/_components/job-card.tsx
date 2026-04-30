"use client";

import Link from "next/link";
import MatchScoreBar from "./match-score-bar";
import type { JobMatch } from "@/lib/jobright-mock";

const fmtSalary = (n: number) =>
  n >= 1000 ? `$${Math.round(n / 1000)}k` : `$${n}`;

export default function JobCard({ match }: { match: JobMatch }) {
  return (
    <Link
      href={`/jobright/matches/${match.id}`}
      className="block rounded-xl border border-white/8 bg-[var(--bg-2)] p-5 transition-all hover:border-[var(--teal-dim)] hover:shadow-[0_0_0_1px_var(--teal-dim)]"
      data-testid="job-card"
    >
      <div className="flex items-start gap-4">
        <div
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/8 font-display text-base text-[var(--text-1)]"
          aria-hidden="true"
        >
          {match.company.slice(0, 1)}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="truncate text-base font-semibold text-[var(--text-0)]">
                {match.title}
              </h3>
              <p className="truncate text-sm text-[var(--text-2)]">
                {match.company} · {match.location}
              </p>
            </div>
            <MatchScoreBar score={match.match_score} />
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[var(--text-2)]">
            <span className="rounded-md bg-white/8 px-1.5 py-0.5">
              {fmtSalary(match.salary_min)}–{fmtSalary(match.salary_max)}
            </span>
            <span className="rounded-md bg-white/8 px-1.5 py-0.5 capitalize">
              {match.remote}
            </span>
            <span className="rounded-md bg-white/8 px-1.5 py-0.5 capitalize">
              {match.level}
            </span>
            {match.visa && (
              <span className="rounded-md bg-[var(--teal-glow)] px-1.5 py-0.5 text-[var(--teal)]">
                visa
              </span>
            )}
            <span className="ml-auto text-[var(--text-3)]">
              {match.posted_days_ago === 0
                ? "today"
                : `${match.posted_days_ago}d ago`}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
