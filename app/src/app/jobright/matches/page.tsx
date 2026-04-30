"use client";

/**
 * Job match feed with filters + infinite scroll.
 */
import { useEffect, useRef, useState, useCallback } from "react";
import JobCard from "../_components/job-card";
import type { JobMatch } from "@/lib/jobright-mock";

type Filters = {
  remote: string;
  level: string;
  visa: string;
  employer: string;
  min_salary: string;
  within_days: string;
};

const DEFAULT_FILTERS: Filters = {
  remote: "any",
  level: "any",
  visa: "any",
  employer: "any",
  min_salary: "0",
  within_days: "30",
};

export default function MatchesPage() {
  const [matches, setMatches] = useState<JobMatch[]>([]);
  const [cursor, setCursor] = useState<number | null>(0);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const sentinel = useRef<HTMLDivElement>(null);

  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (reset = false) => {
      if (loading) return;
      const c = reset ? 0 : cursor;
      if (c === null) return;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          cursor: String(c),
          page_size: "16",
          ...filters,
        });
        const r = await fetch(`/api/jobright/matches?${qs.toString()}`);
        if (!r.ok) {
          throw new Error(`Match feed unavailable (HTTP ${r.status}).`);
        }
        const j = await r.json();
        setMatches((prev) => (reset ? (j.matches ?? []) : [...prev, ...(j.matches ?? [])]));
        setCursor(j.next_cursor ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load matches.");
      } finally {
        setLoading(false);
      }
    },
    [cursor, filters, loading],
  );

  useEffect(() => {
    setMatches([]);
    setCursor(0);
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  useEffect(() => {
    if (!sentinel.current) return;
    const obs = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) load(false);
    });
    obs.observe(sentinel.current);
    return () => obs.disconnect();
  }, [load]);

  return (
    <main className="space-y-6" data-testid="matches-page">
      <header className="flex items-end justify-between">
        <div>
          <h1 className="font-display text-3xl">Matches</h1>
          <p className="text-sm text-[var(--text-2)]">
            {matches.length} jobs scored against your resume.
          </p>
        </div>
      </header>

      <FiltersBar filters={filters} onChange={setFilters} />

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--red)]/40 bg-[var(--red)]/10 p-3 text-sm text-[var(--red)]"
        >
          {error}
        </div>
      )}

      {loading && matches.length === 0 ? (
        <SkeletonGrid />
      ) : !loading && matches.length === 0 ? (
        <div
          data-testid="matches-empty-state"
          className="rounded-xl border border-white/10 bg-[var(--bg-2)] p-8 text-center text-sm text-[var(--text-2)]"
        >
          <p className="mb-3">No matches yet — your resume is uploaded but the match pipeline hasn&apos;t produced results.</p>
          <p>
            <a href="/jobright" className="text-[var(--teal)] hover:underline">Run a portal scan</a>
            {" "}or{" "}
            <a href="/jobright/onboarding" className="text-[var(--teal)] hover:underline">finish onboarding</a>
            {" "}to get started.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            {matches.map((m) => (
              <JobCard key={m.id} match={m} />
            ))}
          </div>

          <div ref={sentinel} className="h-12 text-center text-xs text-[var(--text-3)]">
            {loading ? "Loading…" : cursor === null ? "End of results" : ""}
          </div>
        </>
      )}
    </main>
  );
}

function SkeletonGrid() {
  return (
    <div className="grid gap-3 md:grid-cols-2" aria-label="Loading matches" aria-busy="true">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="h-28 rounded-xl border border-white/8 bg-[var(--bg-2)] animate-pulse"
        />
      ))}
    </div>
  );
}

function FiltersBar({
  filters,
  onChange,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
}) {
  const set = (k: keyof Filters, v: string) =>
    onChange({ ...filters, [k]: v });
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[var(--bg-2)] p-3 text-sm">
      <Sel label="Remote" value={filters.remote} onChange={(v) => set("remote", v)}
        opts={[["any", "Any"], ["remote", "Remote"], ["hybrid", "Hybrid"], ["onsite", "Onsite"]]} />
      <Sel label="Level" value={filters.level} onChange={(v) => set("level", v)}
        opts={[["any", "Any"], ["entry", "Entry"], ["mid", "Mid"], ["senior", "Senior"], ["staff", "Staff"], ["principal", "Principal"]]} />
      <Sel label="Visa" value={filters.visa} onChange={(v) => set("visa", v)}
        opts={[["any", "Any"], ["yes", "Sponsors"], ["no", "No sponsorship"]]} />
      <Sel label="Employer" value={filters.employer} onChange={(v) => set("employer", v)}
        opts={[["any", "Any"], ["FAANG", "FAANG"], ["BigTech", "Big Tech"], ["Public", "Public"], ["Unicorn", "Unicorn"], ["Startup", "Startup"]]} />
      <Sel label="Posted" value={filters.within_days} onChange={(v) => set("within_days", v)}
        opts={[["1", "24h"], ["7", "7 days"], ["30", "30 days"], ["365", "Any time"]]} />
      <label className="flex items-center gap-2 text-xs text-[var(--text-2)]">
        Min $
        <input
          type="number"
          className="w-24 rounded-md border border-white/10 bg-[var(--bg-3)] px-2 py-1 text-xs"
          value={filters.min_salary}
          onChange={(e) => set("min_salary", e.target.value)}
        />
      </label>
    </div>
  );
}

function Sel({
  label,
  value,
  onChange,
  opts,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  opts: [string, string][];
}) {
  return (
    <label className="flex items-center gap-2 text-xs text-[var(--text-2)]">
      {label}
      <select
        className="rounded-md border border-white/10 bg-[var(--bg-3)] px-2 py-1 text-xs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {opts.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
